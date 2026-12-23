"""Project drafts from one opted-in local Codex conversation. No remote calls."""
import hashlib
import json
import os
import re
import subprocess

import briefs
import recent
import thread_stats

# Opt-in local project names supplement repositories found in conversation URLs.
ALIASES = {}
for _name in os.environ.get("AGENT_KANBAN_PROJECTS","").split(",")[:60]:
    _name=_name.strip()
    if re.fullmatch(r"[\w][\w. -]{1,39}",_name) and not briefs._PRIVATE.search(_name):
        ALIASES.setdefault(_name,(_name,))
REPO = re.compile(r'https://github\.com/([\w.-]{1,50})/([A-Za-z0-9][A-Za-z0-9_.-]{1,39})(?=[/?#)\s]|$)', re.I)
DEFER = re.compile(r'绕开|先跳过|暂缓|先放一放|先不做|暂停|暂时不做|先搁置')
PENDING = re.compile(r'尚未|还未|需要验证|仍需|还需要|待验证|暂未|未验证|下一步|接下来|等待(?:维护者|确认|审批)|可以尝试')
RESULT = re.compile(r'已(?:经)?(?:正式)?(?:找到|修复|完成|合并|通过|发布|复现|定位|验证|提交|解决|推送|发现|追加)|使用了真实|进入正式版本|验证通过|已在本地')
LIMIT = 256 * 1024 * 1024
MAX_PROJECTS = 12


def read(thread, *, excerpt=None):
    if not thread_stats._UUID.fullmatch(thread):
        raise ValueError("请从已加入看板的对话中选择。")
    try:
        with recent._server() as call:
            row = call("thread/read", {"threadId":thread,"includeTurns":False},2).get("thread") or {}
            if row.get("id")!=thread or row.get("ephemeral"):
                raise ValueError()
            path = thread_stats._path(thread,row.get("path"))
            preview = row.get("preview")
        with path.open("rb") as stream:
            if excerpt is not None:
                return excerpt(_messages(stream,preview))
            return analyze(stream,preview)
    except (OSError,ValueError,RuntimeError,AttributeError,RecursionError,subprocess.SubprocessError):
        raise ValueError("暂时无法核对这条对话，请刷新后重试。") from None


def _messages(stream,preview):
    if isinstance(preview,str) and preview.strip():
        yield "preview",0,None,preview[:12000]
    contexts={}
    current=None
    while stream.tell()<LIMIT:
        raw=stream.readline(briefs._MAX_ENTRY+1)
        if not raw:
            break
        if len(raw)>briefs._MAX_ENTRY:
            while raw and not raw.endswith(b"\n") and stream.tell()<LIMIT:
                raw=stream.readline(briefs._MAX_ENTRY)
            continue
        if not any(k in raw[:512] for k in (b'"turn_context"',b'"task_complete"',b'"user_message"',b'"message"',b'"agent_message"',b'"task_started"',b'"turn_aborted"')):
            continue
        try:
            row=json.loads(raw)
            if not isinstance(row,dict) or not isinstance(row.get("payload"),dict):
                continue
            data=row["payload"]
            tid=data.get("turn_id")
            if row.get("type")=="turn_context":
                current=contexts.setdefault(tid,len(contexts)+1) if isinstance(tid,str) and tid.strip() and len(tid)<=128 else None
                continue
            # Progress messages contribute only predefined activity hints. They
            # are never evidence for the project's status or output verbatim.
            if (current and row.get("type")=="response_item" and data.get("type")=="message"
                    and data.get("role")=="assistant" and data.get("phase")=="commentary"):
                for part in data.get("content") or ():
                    if isinstance(part,dict) and part.get("type")=="output_text" and isinstance(part.get("text"),str):
                        hints=re.findall(r"算子|SIMD|基准|性能测试|benchmark|实测|吞吐|耗时|正确性",part["text"][:4000],re.I)
                        if hints:
                            yield "signal",current,None," ".join(hints[:12])
                continue
            event=briefs._message(row)
            if not event:
                continue
            role,msg=event
            if role=="boundary":
                current=None
                continue
            n=contexts.get(tid) if isinstance(tid,str) else current
            if not n or not isinstance(msg,str) or not msg.strip():
                continue
            stamp=thread_stats.parse_ended_at(row.get("timestamp"))
            yield role,n,int(stamp.timestamp()) if stamp else None,msg[:12000]
        except (ValueError,OverflowError,TypeError,RecursionError):
            continue


def normalize_dots(text):
    return re.sub(r"(?<=[a-zA-Z0-9])。(?=[a-zA-Z0-9])", ".", text)


def _names(messages):
    labels={alias.casefold():name for name,aliases in ALIASES.items() for alias in aliases}
    for _,_,_,msg in messages:
        for owner,repo in REPO.findall(msg):
            repo=repo.removesuffix(".git")
            if (len(labels)>100 or briefs._PRIVATE.search(repo) or not re.search("[A-Za-z]",repo)
                    or repo.casefold() in {"issues","pull","pulls","actions","settings"}):
                continue
            labels.setdefault(repo.casefold(),repo)
    if not labels:
        return lambda text: set()
    pattern=re.compile(r"(?<![a-zA-Z0-9_])(?:"+"|".join(re.escape(k) for k in sorted(labels,key=len,reverse=True))+r")(?![a-zA-Z0-9_])",re.I)
    return lambda text: {labels[match.group().casefold()] for match in pattern.finditer(text) if match.group().casefold() in labels}


def topic_hints(messages):
    """One supported project explicitly named by the user. Never return excerpts."""
    recognize=_names(messages)
    mentions={}
    explicit=set()
    for role,i,_,msg in messages:
        if not i or role not in ("user","final"):
            continue
        names=recognize(msg)
        if role=="user" and names:
            explicit.add(i)
        mentions.setdefault(i,set()).update(names)
    return {str(i):next(iter(names)) for i,names in mentions.items() if i in explicit and len(names)==1}


def activities(messages):
    """Return fixed labels only. Never infer a project from 'continue' alone."""
    turns={}
    for role,index,_,text in messages:
        if index and role in ("user","final","signal"):
            turns.setdefault(index,{}).setdefault(role,[]).append(text)
    labels={}
    for n,parts in sorted(turns.items()):
        question=" ".join(parts.get("user",()))[:500]
        reply=" ".join(parts.get("final",()))[:1800]
        signals=" ".join(parts.get("signal",()))
        text=question+" "+reply
        kernel=r"算子|SIMD|cache optimization|kernel\b"
        experiment=r"基准|性能测试|benchmark|实测|吞吐|耗时|正确性"
        prior=labels.get(n-1) in ("算子优化方案","算子性能实验")
        # A rental question can mention an operator in the answer. Prioritize
        # the explicit request over incidental benchmark or kernel keywords.
        if re.search(r"已经验证了什么|验证了哪些|验证什么|实验说明什么|测试结果怎么理解|解释.{0,6}(?:实验|结果)",question):
            label="实验结果解读"
        elif (re.search(r"这[个张款].{0,4}卡.{0,5}(?:可以|能用|合适|行吗)|显卡兼容",question)
              and re.search(r"GPU|显卡|CUDA|英伟达|NVIDIA|MUSA",text,re.I)):
            label="GPU 兼容性核对"
        elif re.search(r"^(?:请)?(?:刷新|查一下|看看|跟进|核对).{0,28}(?:\bPR\b|合并请求|拉取请求)",question,re.I) and not re.search("改代码|修复|推送|回复|提交",question):
            label="PR 状态查询"
        elif re.search(r"哪[里儿]租|去哪.{0,6}租|租卡平台|哪里有卡|哪家.{0,6}有卡|卡紧张|没卡|缺卡|有货吗|换.{0,4}平台|租用渠道",question) and re.search(r"云平台|显卡|GPU|云算力|租卡|算力平台",text,re.I):
            label="GPU 租赁咨询"
        elif (re.search(r"打开后粘贴|终端|截图|环境已经|驱动版本|环境变量|安装依赖",reply[:200])
                and re.search(r"双卡|CUDA|显卡|GPU",reply,re.I) and not question.strip()):
            label="GPU 环境核对"
        elif not question.strip() and re.search("弹性部署服务|目前暂停新建云主机|创建云主机",reply[:240]):
            label="云主机操作指引"
        elif (re.search(r"我[们]?已经(?:做出|实现|完成)|已(?:经)?(?:实测|跑出|验证)|写了.{0,10}原型",reply[:160])
              and re.search(kernel,reply,re.I) and re.search(experiment,signals,re.I)):
            label="算子性能实验"
        elif (re.search(r"(?:买|选|租|用).{0,8}(?:显卡|什么卡|哪张卡|哪种卡|GPU)|预算|多少钱|跑多久|租多久|每小时",question,re.I)
                and re.search(r"云平台|显卡|GPU|云算力",text,re.I)):
            label="GPU 选型与预算"
        elif ((re.search(kernel,text+" "+signals,re.I) or (prior and "继续" in question))
                and (re.search(experiment,signals,re.I) or re.search(r"实测|测试通过|基准结果|加速比|性能数据",reply))):
            label="算子性能实验"
        elif re.search(kernel,question,re.I) or (re.search(kernel,reply,re.I) and re.search(r"优化方向|优化方案|可以尝试|实现方案|优化原型|设计方案",reply)):
            label="算子优化方案"
        elif re.search(r"P\s*/\s*D|分离部署",question,re.I):
            label="推理部署讨论"
        elif re.search(r"prefill|decode|KV\s*Cache|批量计算|动态批处理",question,re.I):
            label="推理原理学习"
        elif re.search(r"\bPR\b|维护者|合并状态",question,re.I):
            label="PR 跟进"
        elif re.search(r"测试|验证|对比|跑分",question):
            label="测试验证"
        elif re.search(r"报错|失败|修复|排查",question):
            label="问题排查"
        elif re.search(r"实现|开发|写代码",question):
            label="代码开发"
        else:
            continue
        labels[n]=label
    return {str(k):v for k,v in labels.items()}


def assessment_hints(messages):
    """Only categorical context from public messages of the opted-in split."""
    hints={}
    for role,index,_,text in messages:
        if not index or role not in ("user","final"):
            continue
        k=str(index)
        flags=hints.setdefault(k,set())
        if role=="user" and re.search(r"付款|下单|扣费|删除数据|上线|生产环境|迁移数据|发布到|推送到|提交PR|部署到生产",text,re.I):
            flags.add("risk")
        if role=="final":
            if re.search(r"无法(?:运行|安装|连接|执行|访问)|没有权限|权限不足|环境不支持|暂停新建|因.{0,6}(?:网络|环境).{0,6}(?:失败|阻塞)|未安装.{0,8}(?:导致|无法)",text):
                flags.add("blocked")
            if re.search(r"测试(?:全部)?通过|全部通过|通过了.{0,10}测试|基准结果|实测加速|跑出了实际加速|逐位一致",text):
                flags.add("validation")
            if re.search(r"未能解决|测试仍未通过|测试仍然失败|未能复现|用例仍失败",text):
                flags.add("incomplete")
    return {k:sorted(v) for k,v in hints.items() if v}


def line_id(line):
    return hashlib.sha256(line.encode()).hexdigest()[:20]


def _milestone(trails,name,n,stamp,phase,text,original):
    """Keep distinct source-backed stages. Never infer progress from a hint or a comparison range."""
    if not text or briefs._PRIVATE.search(text):
        return
    rows=trails.setdefault(name,[])
    text=briefs._short(text)
    if any(x["text"]==text for x in rows):
        return
    rows.append(dict(phase=phase,index=n,saved=stamp,text=text,anchor=line_id(original)))
    if len(rows)>6:
        del rows[1]


def _opening(trails,lines,names):
    # Keep a short excerpt only if the source explicitly names one project.
    for line,hits in zip(lines,names):
        if len(hits)!=1 or briefs._PRIVATE.search(line):
            continue
        if line.endswith(("?", "？")):
            _milestone(trails,next(iter(hits)),0,None,"问题",line,line)
        elif re.search("初试|首次实验|本地测试",line):
            _milestone(trails,next(iter(hits)),0,None,"初试",line,line)


def analyze(stream,preview=None):
    messages=list(_messages(stream,preview))
    labels=activities(messages)
    messages=[m for m in messages if m[0]!="signal"]
    recognize=_names(messages)
    projects={}
    trails={}
    seen=set()
    for role,n,stamp,msg in messages:
        # Ignore repeated copies of the same final answer in response items,
        # event messages and task_complete. Never output raw Markdown or links.
        marker=(role,n,hash(msg))
        if marker in seen:
            continue
        seen.add(marker)
        lines=briefs._sentences(normalize_dots(msg))
        lines=[s for s in lines if 4<=len(s)<=220]
        names=[recognize(s) for s in lines]
        if role=="preview":
            _opening(trails,lines,names)
        # A result headline may name its project in the immediately following
        # sentence. Require an explicit scope there and a concrete next step.
        if (role=="final" and len(lines)>2 and not names[0] and len(names[1])==1
                and re.search("已经?(?:做出|完成|实现).*原型",lines[0])
                and re.match(r"^这次(?:进入了|在|针对)",lines[1])
                and not re.search("假设|预计|如果|是否|尚未|未完成|[?？]",lines[0]+lines[1])):
            project=next(iter(names[1]))
            for pos in range(2,min(20,len(lines))):
                if names[pos]-{project}:
                    break
                if lines[pos].startswith("下一步"):
                    summary=re.sub(r"^(?:可以，)?我们已经","已",lines[0])
                    projects[project]=dict(name=project,summary=briefs._short(summary),
                        next=briefs._short(lines[pos].removeprefix("下一步")),state="active",index=n,saved=stamp,hold=False,
                        evidence=f"本地第 {n} 轮 · 最终答复")
                    _milestone(trails,project,n,stamp,"原型",summary,lines[0])
                    break
        for j,(line,hits) in enumerate(zip(lines,names)):
            if len(hits)!=1 or "？" in line or "?" in line:
                continue
            name=next(iter(hits))
            pause=role=="user" and DEFER.search(line) and not re.search("无需|不必|不再|不用|是否|不要|不能",line)
            if role=="user" and not pause:
                continue
            if not pause and not RESULT.search(line):
                continue
            if not pause and re.search(r'假如|如果|例如|假设|有望|预计|能否|是否|尚未完成|未完成|并未|尚未通过',line):
                continue
            if role=='final' and len(set().union(*names[:j]))>1 and j>4:
                continue
            todo=""
            if pause:
                status="waiting"
                todo="已暂缓，等待重新确认方向"
            else:
                status="unknown"
                for k in range(j,min(j+10,len(lines))):
                    if names[k]-{name}:
                        break
                    step=lines[k]
                    match=PENDING.search(step)
                    if match:
                        todo=briefs._short(step[match.start():] if k==j else step)
                        break
                if "方向" in line and role=="final":
                    for subject in lines[j+1:j+5]:
                        if recognize(subject)-{name}:
                            break
                        if re.search(r'(?:优化|方案|实验|设计)（[A-Za-z0-9 -]+）$',subject):
                            line=f"已找到方向 · {subject}"
                            break
                if role=="final" and todo:
                    status="active"
                elif role=="final" and re.search("已(?:经)?(?:正式)?合并|全部进入正式版本",line):
                    status="done"
            evidence="开场材料 · 待核对" if not n else f"本地第 {n} 轮 · "+("用户要求" if pause else "最终答复")
            if pause:
                evidence+=" · "+briefs._short(line)
                line="按用户要求，暂不推进 "+name
                todo="重新确认方向后再继续"
            elif todo and line.endswith("，"+todo):
                line=line[:-(len(todo)+1)]
            existing=projects.get(name)
            if existing and existing["index"]==n and role!="preview":
                if existing["hold"] or not pause:
                    continue
            projects[name]=dict(name=name,summary=briefs._short(line),next=todo,state=status,
                                evidence=evidence,index=n,saved=stamp,hold=bool(pause))
            stage="暂缓" if pause else "方向" if "找到方向" in line else "合并" if status=="done" else "进展"
            if "正式发布" in line or "进入正式版本" in line:
                stage="发布"
            elif "本地验证通过" in line:
                stage="本地验证"
            elif "草稿" in line:
                stage="草稿"
            if "模拟" in line and "验证" in line:
                stage="验证范围"
            _milestone(trails,name,n,stamp,stage,line,lines[j])
    for name,draft in projects.items():
        trail=trails.get(name,[])
        # State the question before the experiment when both came from the same preview.
        trail.sort(key=lambda row:(row["index"],row["phase"]!="问题"))
        draft["trail"]=trail
    return dict(items=sorted(projects.values(),key=lambda d:-d["index"]),
                partial=bool(stream.read(1)),activities=labels,hints=assessment_hints(messages),
                topicHints=topic_hints(messages))


def key(thread,name):
    return "project:"+thread+"."+hashlib.sha256(name.casefold().encode()).hexdigest()[:20]


def expand(parent,names,result):
    lookup={r["name"]:r for r in result["items"]}
    cards=[]
    for name in names:
        draft=lookup.get(name)
        if not draft:
            draft=dict(summary="本次未找到可核对的进度",state="unknown",next="",saved=None,
                       evidence="请在原对话核对，或调整拆分范围")
        cards.append(dict(kind="project",key=key(parent["thread"],name),thread=parent["thread"],
                          project=name,task=name,tag=name[:2].upper(),saved=draft["saved"],state=draft["state"],
                          done=draft["summary"],next=draft["next"],source=draft["evidence"],
                          draft=draft,partial=result["partial"]))
    return cards
