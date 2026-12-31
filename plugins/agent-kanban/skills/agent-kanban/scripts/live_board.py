"""On-demand loopback app. No accounts, remote scripts or background installation."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import secrets
import tempfile
import sqlite3
import threading
import time
import webbrowser

import dashboard
import insights
import workspace
import token_hub
import periods
import linked_tasks
import portable
import model_review
import topic_map
import story


def read_language(root):
    try:
        value = (root / "language.txt").read_text(encoding="ascii").strip()
    except (OSError, UnicodeError):
        return None
    return value if value in ("zh-CN", "en") else None


def read_mode(root):
    try:
        if (root / "mode.txt").read_text(encoding="ascii").strip() == "pro":
            return "pro"
    except (OSError, UnicodeError):
        pass
    return "lite"


def save_language(root, value):
    if value not in ("zh-CN", "en"):
        raise ValueError("不支持的界面语言")
    save_preference(root, "language.txt", value)


def save_preference(root, name, value):
    root.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", dir=root, encoding="ascii", delete=False) as f:
        f.write(value)
    try:
        os.replace(f.name, root / name)
    finally:
        if os.path.exists(f.name):
            os.unlink(f.name)


class Session:
    def __init__(self, path, args):
        self.path, self.args = path, args
        self.lock = threading.Lock()
        self.data = None
        self.inspected = {}
        self.lite_previews = {}

    def selected_reports(self):
        # Unpinned reports live only for this review session. Keep fresh page
        # loads and the saved board independent of these lookups.
        if not self.inspected:
            return self.data
        selected = dict(self.data, reports={**self.inspected, **self.data["reports"]})
        selected["periods"] = periods.summarize(selected["reports"])
        model_review.populate(self.path.parent, selected)
        return selected

    def reload(self):
        self.data = dashboard.prepare(self.path, self.args)
        self.inspected.clear()
        self.lite_previews.clear()
        self.data.update(live=True, revision=secrets.token_hex(12), language=read_language(self.path.parent), mode=read_mode(self.path.parent),
                         tourSeen=(self.path.parent / "tour-seen").exists())
        self.preview = None
        if topic_map.restore_sources(self.path.parent,self.data):
            self.data["periods"]=periods.summarize(self.data["reports"])
            model_review.populate(self.path.parent,self.data)
        self.refresh_topics()
        return self.data

    def refresh_topics(self):
        try:
            topic_map.populate(self.path.parent,self.data)
        except (OSError,ValueError,sqlite3.Error):
            self.data["topics"]=[]
            self.data["warnings"].append("主题关联暂不可读，请刷新看板。")
        try:
            self.data["stories"] = story.build(self.path.parent, self.data)
        except (OSError, ValueError, sqlite3.Error):
            self.data["stories"] = {}
            self.data["warnings"].append("话题脉络暂不可用。")

    def apply(self, msg):
        if not isinstance(msg, dict):
            raise ValueError("请求格式不正确")
        with self.lock:
            action = msg.get("action")
            if action == "refresh":
                return self.reload()
            if msg.get("revision") != self.data["revision"]:
                raise ValueError("看板已更新，请刷新后再试")
            chats = {c["id"]:c for c in self.data["recent"]}
            cards = {c["key"]:c for c in self.data["board"]}
            key = msg.get("key")
            if not isinstance(key, str):
                raise ValueError("请先选一项")
            if action == "tour_seen" and key == "welcome":
                self.path.parent.mkdir(parents=True, exist_ok=True)
                (self.path.parent / "tour-seen").touch(exist_ok=True)
                self.data["tourSeen"] = True
                return {"tourSeen": True}
            if action == "mode" and key in ("lite", "pro"):
                save_preference(self.path.parent, "mode.txt", key)
                self.data["mode"] = key
                return {"mode": key}
            if action == "language":
                save_language(self.path.parent, key)
                self.data["language"] = key
                return {"language": key}
            if action=="recent_usage":
                import local_usage
                return local_usage.recent_totals(chats)
            if action in ("story_source", "story_edit"):
                fields = msg.get("fields")
                step = story.find(self.data, key, fields)
                if action == "story_source":
                    return story.source(self.data, step, fields)
                story.revise(self.path.parent, step, fields)
                self.data["stories"] = story.build(self.path.parent, self.data)
                self.data["revision"] = secrets.token_hex(12)
                return dict(stories=self.data["stories"], revision=self.data["revision"])
            if not isinstance(action, str):
                raise ValueError("请选择操作")
            if action == "lite_trial":
                model_review.record_trial(self.path.parent, self.data, key, msg.get("fields"))
                self.data["revision"] = secrets.token_hex(12)
                return dict(topics=self.data["topics"], revision=self.data["revision"])
            if action == "lite_preview" and key in chats:
                # Load only a user-selected chat. Never put prompt text into the saved board.
                report = self.data["reports"].get(key) or self.lite_previews.get(key)
                if not report:
                    report = topic_map.source_report(chats[key])
                if not report:
                    raise ValueError("本机没有可提取的已完成轮次，未加入看板。")
                if key not in self.data["reports"]:
                    self.lite_previews[key] = report
                import project_split
                def excerpts(messages):
                    return {i:story._quotes(text)[:100] for role,i,_,text in messages if role=="user" and i}
                try:
                    prompts = project_split.read(key, excerpt=excerpts)
                except ValueError:
                    prompts = {}
                return dict(turns=[dict(index=t["index"], text=prompts.get(t["index"]) or
                                         report.get("topicHints",{}).get(str(t["index"]), ""))
                                   for t in report["timeline"] if t.get("status")=="completed"])
            if action == "lite_link":
                fields = msg.get("fields")
                if not isinstance(fields, dict) or not isinstance(fields.get("parts"), list):
                    raise ValueError("请选择片段。")
                parts = fields["parts"]
                ids = {p["thread"] for p in parts if isinstance(p,dict) and isinstance(p.get("thread"),str)}
                reports = dict(self.data["reports"])
                for tid in ids:
                    if tid not in chats or (tid not in reports and tid not in self.lite_previews):
                        raise ValueError("请重新选择对话片段。")
                    if tid not in reports:
                        reports[tid] = self.lite_previews[tid]
                selected = topic_map.add_many(self.path.parent, dict(self.data,reports=reports),
                                              key, fields.get("name"), parts)
                for tid in ids:
                    self.lite_previews.pop(tid, None)
                    self.inspected.pop(tid, None)
                self.data["reports"] = reports
                self.data["periods"] = periods.summarize(reports)
                model_review.populate(self.path.parent, self.data)
                self.refresh_topics()
                self.preview = None
                self.data["revision"] = secrets.token_hex(12)
                return dict(self.data, selected=selected)
            if action=="topic_preview" and key in chats:
                report=topic_map.source_report(chats[key])
                if not report or not any(r.get("status")=="completed" for r in report["timeline"]):
                    raise ValueError("本机没有可提取的已完成轮次，未加入看板。")
                self.preview=(key,self.data["revision"],report)
                return dict(thread=key,preview=report)
            if action in ("topic_add","topic_remove"):
                fields=msg.get("fields")
                tid=fields.get("thread") if action=="topic_add" and isinstance(fields,dict) else None
                preview=self.preview if self.preview and self.preview[:2]==(tid,self.data["revision"]) else None
                base=self.data
                if not preview and isinstance(tid,str) and tid in self.inspected and tid not in base["reports"]:
                    preview=(tid, self.data["revision"], self.inspected[tid])
                if preview:
                    base=dict(base,reports={**base["reports"],tid:preview[2]})
                selected=topic_map.change(self.path.parent,base,action,key,fields)
                if preview:
                    self.data["reports"]=base["reports"]
                    self.data["periods"]=periods.summarize(self.data["reports"])
                    model_review.populate(self.path.parent,self.data)
                self.preview=None
                self.refresh_topics()
                self.data["revision"]=secrets.token_hex(12)
                answer=dict(topics=self.data["topics"],chatFeedback=self.data.get("chatFeedback",{}), stories=self.data["stories"], selected=selected,revision=self.data["revision"])
                if preview:
                    self.inspected.pop(tid,None)
                    session_view=self.selected_reports()
                    answer.update(thread=tid,report=preview[2],periods=session_view["periods"],checkup=session_view["checkup"],
                                  shiftReasons=session_view["shiftReasons"])
                return answer
            if action == "shift_reason":
                selected = self.selected_reports()
                model_review.record_shift(self.path.parent, selected, key, msg.get("fields"))
                if selected is not self.data:
                    self.data["shiftReasons"] = [r for r in selected["shiftReasons"]
                                                 if r["thread"] in self.data["reports"]]
                self.data["revision"] = secrets.token_hex(12)
                return dict(shiftReasons=selected["shiftReasons"], revision=self.data["revision"])
            if action=="effort_vote":
                model_review.record_effort(self.path.parent,self.data,key,msg.get("fields"))
                self.data["revision"]=secrets.token_hex(12)
                return dict(effortWeek=self.data["effortWeek"],topics=self.data["topics"],chatFeedback=self.data.get("chatFeedback",{}),revision=self.data["revision"])
            if action=="checkup_vote":
                selected = self.selected_reports()
                model_review.record(self.path.parent,selected,key,msg.get("fields"))
                if selected is not self.data:
                    model_review.populate(self.path.parent,self.data)
                self.data["revision"]=secrets.token_hex(12)
                self.refresh_topics()
                return dict(checkup=selected["checkup"],topics=self.data["topics"],chatFeedback=self.data.get("chatFeedback",{}),effortWeek=selected["effortWeek"],revision=self.data["revision"])
            if action in ("split_preview","split_save"):
                import project_split
                parent=cards.get(key)
                if not parent or parent["kind"]!="pin" or parent["thread"] not in chats:
                    raise ValueError("请选择最近列表中已关注的对话。")
                thread=parent["thread"]
                selected=parent.get("projects",[])
                if action=="split_preview":
                    preview=project_split.read(thread)
                    self.split_preview=(key,self.data["revision"],[r["name"] for r in preview["items"]])
                    return preview
                previous=getattr(self,"split_preview",None)
                fields=msg.get("fields")
                if fields and (not previous or previous[:2]!=(key,self.data["revision"])):
                    raise ValueError("请先预览这条对话的拆分结果。")
                workspace.choose_projects(self.path.parent,thread,fields,selected+(previous[2] if fields else []))
                self.split_preview=None
                return self.reload()
            if action in linked_tasks.ACTIONS:
                created = linked_tasks.change(self.path.parent, self.data, action, key, msg.get("fields"))
                linked_tasks.populate(self.path.parent, self.data, True)
                self.data["revision"] = secrets.token_hex(12)
                return dict(self.data, createdTask=created if action == "new_task" else None)
            if action == "import" and portable.has_digest(self.path.parent, key):
                raise ValueError("这个文件已关联任务，不能重复导入")
            if action in ("analyze","track_turns") and key in chats:
                import thread_stats
                split=any(c["kind"]=="project" and c["thread"]==key for c in cards.values())
                if action=="track_turns" and not split:
                    raise ValueError("请先在已关注的对话中选择拆分项目。")
                report = thread_stats.summarize(key)
                if split:
                    import project_split
                    parts=project_split.read(key)
                    report["activities"]=parts.get("activities",{})
                    report["topicHints"]=parts.get("topicHints",{})
                    report["assessmentHints"]=parts.get("hints",{})
                elif key in self.data["pins"]:
                    import briefs
                    briefs.summarize(key,activity_report=report)
                report.update(insight=insights.analyze(report), title=chats[key]["title"])
                if key in self.data["reports"] or any(c.get("thread")==key for c in cards.values()):
                    self.data["reports"][key]=report
                    self.data["periods"]=periods.summarize(self.data["reports"])
                    model_review.populate(self.path.parent,self.data)
                    self.refresh_topics()
                else:
                    self.inspected[key]=report
                selected=self.selected_reports()
                return {"report":report,"topics":self.data["topics"],"chatFeedback":self.data.get("chatFeedback",{}),"stories":self.data["stories"],"periods":selected["periods"],
                        "checkup":selected["checkup"],"effortWeek":selected["effortWeek"],
                        "shiftReasons":selected["shiftReasons"]}
            if action in ("rate","import","remove_import","add_kind","remove_kind"):
                token_hub.change(self.path.parent, self.data, action, key, msg.get("fields"))
                token_hub.enrich(self.path.parent, self.data)
                self.data["revision"] = secrets.token_hex(12)
                return self.data
            if action == "pin" and key in chats:
                key = "pin:" + key
            elif (action not in ("edit", "reset", "unpin") or key not in cards
                  or (action == "unpin" and cards[key]["kind"] != "pin")):
                raise ValueError("只能操作看板内的项目")
            workspace.change(self.path.parent, action, key, msg.get("fields"))
            return self.reload()


class Handler(BaseHTTPRequestHandler):
    def setup(self):
        super().setup()
        self.connection.settimeout(15)

    def log_message(self, fmt, *args):
        pass

    def send(self, code, content, mime="application/json"):
        raw = content.encode("utf8")
        self.send_response(code)
        self.send_header("Content-Type", mime+"; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'none'; connect-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
        self.end_headers()
        self.wfile.write(raw)

    def authorized(self, suffix=""):
        return (self.headers.get("Host") == self.server.local_host and
                self.path == self.server.entry + suffix)

    def do_GET(self):
        if not self.authorized():
            return self.send(404, "{}")
        self.server.active = time.monotonic()
        with self.server.session.lock:
            session = self.server.session
            current = dict(session.data, warnings=list(session.data.get("warnings", [])))
            linked_tasks.populate(session.path.parent, current, True)
            page = dashboard.render(current)
        self.send(200, page, "text/html")

    def do_POST(self):
        if (not self.authorized("action") or self.headers.get("Origin") != "http://" + self.server.local_host
                or self.headers.get("Content-Type") != "application/json"
                or self.headers.get("X-Board") != "local"):
            return self.send(403, "{}")
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 8192:
                return self.send(400, "{}")
            msg = json.loads(self.rfile.read(size))
            if isinstance(msg,dict) and msg.get("action")=="local_usage":
                import local_usage
                if msg.get("key") not in ("30","60","day","week"):
                    raise ValueError("请选择统计时间")
                with self.server.session.lock:
                    result=local_usage.report(msg["key"])
            else:
                result = self.server.session.apply(msg)
            self.server.active = time.monotonic()
            self.send(200, json.dumps(result, ensure_ascii=False))
        except (ValueError, RecursionError, TypeError, KeyError, sqlite3.Error, OSError, RuntimeError) as exc:
            if isinstance(exc, (ConnectionError, TimeoutError)):
                return
            detail = str(exc) if type(exc) is ValueError else "本次操作未完成，请刷新后重试"
            self.send(400, json.dumps({"error": detail}))


def create(session):
    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    server.local_host = "127.0.0.1:%d" % server.server_port
    server.entry = "/" + secrets.token_urlsafe(24) + "/"
    server.url = "http://" + server.local_host + server.entry
    server.session = session
    server.active = time.monotonic()
    server.timeout = 2
    return server


def serve(path, args):
    session = Session(path, args)
    session.reload()
    with create(session) as server:
        print(json.dumps({"url": server.url, "idle_minutes": 60}, ensure_ascii=False), flush=True)
        if args.open:
            webbrowser.open(server.url)
        try:
            while time.monotonic() - server.active < 3600 or session.lock.locked():
                server.handle_request()
        except KeyboardInterrupt:
            pass
    return {"stopped": True}
