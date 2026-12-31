"""Synthetic dashboard workflows against an ephemeral local HTTP server."""
import base64
from contextlib import contextmanager, redirect_stdout
from http.client import HTTPConnection
from io import StringIO
import json
from pathlib import Path
import re
import sys
import tempfile
import threading
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from uuid import UUID

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "plugins/agent-kanban/skills/agent-kanban/scripts"))
import briefs
import handoff
import live_board
import recent
import thread_stats


def synthetic_report(_key):
    usage = dict(input_tokens=80, cached_input_tokens=30, output_tokens=20,
                 reasoning_output_tokens=5, total_tokens=100)
    turn = dict(index=1, status="completed", model="fixture", effort="high", **usage)
    return dict(turns=1, completed=1, aborted=0, usage=usage, timeline=[turn], warnings=[])


class LiveBoardTests(unittest.TestCase):
    def setUp(self):
        scratch = Path(tempfile.gettempdir()) / "kanban-test-live"
        if not scratch.is_absolute() or not Path(scratch.anchor).exists():
            scratch = Path(tempfile.gettempdir()) / "agent-kanban-tests-live"
        scratch.mkdir(parents=True, exist_ok=True)
        tmp = tempfile.TemporaryDirectory(dir=scratch, prefix="看板 ")
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name).resolve() / "isolated data" / "handoff.sqlite3"
        self.args = SimpleNamespace(check=None, thread=None, recent=100, turn_note=None,
                                    view="work", workspace=True, live=True, open=False)
        self.uid = str(UUID(int=1))
        self.key = "pin:" + self.uid
        self.chat = dict(id=self.uid, title="示例任务", updated=1770000000,
                         folder="工作区", model="fixture", effort="high")
        self.draft = dict(state="active", summary="已确认需求", next="运行回归测试", evidence="模拟答复")
        self.mock(handoff, "database", return_value=self.path)
        self.recent = self.mock(recent, "list_chats", side_effect=lambda limit: [self.chat.copy()])
        self.brief = self.mock(briefs, "summarize", return_value=self.draft)
        self.stats = self.mock(thread_stats, "summarize", side_effect=synthetic_report)
        self.browser = self.mock(live_board.webbrowser, "open")

    def mock(self, module, attr, **kw):
        change = patch.object(module, attr, **kw)
        self.addCleanup(change.stop)
        return change.start()

    @contextmanager
    def board(self):
        session = live_board.Session(self.path, self.args)
        session.reload()
        with live_board.create(session) as server:
            self.server = server
            thread = threading.Thread(target=server.serve_forever, args=(0.02,), daemon=True)
            thread.start()
            try:
                yield
            finally:
                server.shutdown()
                thread.join(timeout=3)
                self.assertFalse(thread.is_alive())

    def request(self, action=None, expected=200, **fields):
        server = self.server
        conn = HTTPConnection("127.0.0.1", server.server_port, timeout=5)
        try:
            if action is None:
                conn.request("GET", server.entry)
            else:
                headers = {"Content-Type": "application/json", "X-Board": "local",
                           "Origin": "http://" + server.local_host}
                body = json.dumps(dict(action=action, **fields), ensure_ascii=False).encode("utf-8")
                conn.request("POST", server.entry + "action", body=body, headers=headers)
            response = conn.getresponse()
            data = response.read().decode("utf-8")
            self.assertEqual(response.status, expected, data[:160])
            if action is not None:
                return json.loads(data)
            self.assertEqual(response.headers.get_content_type(), "text/html")
            payload = re.search(r"atob\('([A-Za-z0-9+/=]+)'\)", data)
            self.assertIsNotNone(payload)
            return json.loads(base64.b64decode(payload[1]))
        finally:
            conn.close()

    def test_locale_and_tour_persist_without_mutating_chats(self):
        with self.board():
            start = self.request()
            self.assertIsNone(start["language"])
            self.assertFalse(start["tourSeen"])
            revision = start["revision"]
            self.request("language", key="en", revision=revision)
            self.request("tour_seen", key="welcome", revision=revision)
            self.assertEqual(self.request()["revision"], revision)
            self.assertEqual(self.request()["recent"], start["recent"])
        with self.board():
            restored = self.request()
            self.assertEqual(restored["language"], "en")
            self.assertTrue(restored["tourSeen"])
            self.request("language", expected=400, key="unknown", revision=restored["revision"])
            self.assertEqual(self.request()["language"], "en")
            self.request("language", key="zh-CN", revision=restored["revision"])
            self.assertEqual(self.request("refresh")["language"], "zh-CN")
        self.assertEqual((self.path.parent / "language.txt").read_bytes(), b"zh-CN")
        self.assertEqual((self.path.parent / "tour-seen").read_bytes(), b"")

    def test_local_render_and_refresh_reads_updated_title(self):
        with self.board():
            initial = self.request()
            self.assertTrue(initial["live"])
            self.assertEqual(initial["recent"], [self.chat])
            self.assertEqual(initial["board"], [])
            self.chat["title"] = "更新后的标题"
            updated = self.request("refresh")
            self.assertNotEqual(updated["revision"], initial["revision"])
            self.assertEqual(updated["recent"][0]["title"], "更新后的标题")
            self.assertEqual(self.request()["revision"], updated["revision"])
            self.assertEqual(self.recent.call_count, 2)
            self.stats.assert_not_called()
            self.brief.assert_not_called()
            self.assertFalse(self.path.parent.exists())

    def test_shift_reason_is_persisted_without_chat_text_or_identifier(self):
        fields = dict(index=1, model="fixture", effort="high", ended_at="", reason="quota")
        with self.board():
            current = self.request()
            self.assertEqual(current["shiftReasons"], [])
            self.request("shift_reason", key=self.uid, fields=fields, revision=current["revision"], expected=400)
            inspected = self.request("analyze", key=self.uid, revision=current["revision"])
            self.assertEqual(inspected["shiftReasons"], [])
            saved = self.request("shift_reason", key=self.uid, fields=fields, revision=current["revision"])
            self.assertEqual(saved["shiftReasons"], [dict(fields, thread=self.uid)])
            self.request("shift_reason", key=self.uid, fields=fields, revision=current["revision"], expected=400)
            self.assertEqual(self.request()["shiftReasons"], [])  # unpinned, hidden on fresh page load
        content = (self.path.parent / "tokens.sqlite3").read_bytes()
        for text in (self.uid, self.chat["title"], fields["model"]):
            self.assertNotIn(text.encode(), content)
        with self.board():
            rev = self.request()["revision"]
            inspected = self.request("analyze", key=self.uid, revision=rev)
            self.assertEqual(inspected["shiftReasons"], [dict(fields, thread=self.uid)])
            pinned = self.request("pin", key=self.uid, revision=rev)
            self.assertEqual(pinned["shiftReasons"], inspected["shiftReasons"])
            changed = self.request("shift_reason", key=self.uid, fields=dict(fields, reason="difficulty"),
                                   revision=pinned["revision"])
            self.assertEqual(changed["shiftReasons"], [dict(fields, thread=self.uid, reason="difficulty")])
            after = self.request("refresh")
            self.assertEqual(after["shiftReasons"], changed["shiftReasons"])
            self.request("shift_reason", key=self.uid, fields=dict(fields, reason="clear"), revision=after["revision"])
            self.assertEqual(self.request("refresh")["shiftReasons"], [])

    def test_tracking_latest_turns_without_comparison_controls(self):
        import project_split
        sample=dict(summary="已验证",next="",state="active",evidence="第 1 轮",saved=None,index=1,name="Alpha")
        self.mock(project_split,"read",return_value={"items":[sample],"partial":False,"activities":{"2":"测试验证"}})
        with self.board():
            def run(action,key,fields=None,expected=200):
                return self.request(action,key=key,fields=fields,expected=expected,revision=self.request()["revision"])
            run("pin",self.uid)
            run("track_turns",self.uid,expected=400)
            run("split_preview",self.key)
            selected=run("split_save",self.key,["Alpha"])["board"][0]
            key=selected["key"]
            fields=dict(first=1,last=1,scope="检查输出",difficulty="hard")
            run("window",key,fields,expected=400)
            report=synthetic_report(self.uid)
            second=dict(report["timeline"][0],index=2,status="open")
            report["turns"]=2
            report["timeline"].append(second)
            self.stats.side_effect=lambda _:report.copy()
            pending=run("track_turns",self.uid)
            self.assertEqual(pending["report"]["activities"]["2"],"测试验证")
            fields["last"]=2
            run("window",key,fields,expected=400)
            second["status"]="completed"
            report["completed"]=2
            updated=run("track_turns",self.uid)
            self.assertEqual(updated["report"]["turns"],2)
            self.assertEqual(updated["report"]["timeline"][-1]["status"],"completed")
            self.assertNotIn("window",self.request()["board"][0])
            self.assertNotIn("readings",self.request()["board"][0])

    def test_old_comparisons_never_return_to_board_or_override_topic_evidence(self):
        import token_hub
        def fixture(uid):
            report=synthetic_report(uid)
            report["timeline"].append(dict(report["timeline"][0],index=2))
            report.update(turns=2,completed=2)
            return report
        self.stats.side_effect=fixture
        with self.board():
            def run(action,key,fields=None,expected=200):
                return self.request(action,key=key,fields=fields,expected=expected,revision=self.request()["revision"])
            run("pin",self.uid)
            root=self.path.parent
            previous=self.request()
            criteria=dict(first=1,last=1,scope="本次核对",difficulty="hard")
            bounds=dict(reference=self.key,left=dict(first=1,last=1,expected=70),right=dict(first=2,last=2,expected=70))
            token_hub.change(root,previous,"window",self.key,criteria)
            token_hub.change_pair(root,previous,"save_pair",self.key,bounds)
            old_pairs=token_hub.pair_history(root,previous)
            self.assertEqual(len(old_pairs),1)
            after=self.request("refresh")
            self.assertNotIn("pairs",after)
            self.assertNotIn("window",after["board"][0])
            for op,fields in [("window",criteria),("forget_window",None),("save_pair",bounds),
                              ("remove_pair",dict(id=old_pairs[0]["id"]))]:
                run(op,self.key,fields,400)
            self.assertEqual(token_hub.pair_history(root,previous),old_pairs)
            self.assertIn(self.key,token_hub.preferences(root)[0])

    def test_project_selection_preserves_independent_edits_and_votes(self):
        import project_split, workspace
        sample=dict(summary="已验证",next="",state="unknown",evidence="开场材料",saved=None)
        read=self.mock(project_split,"read",return_value={"items":[dict(sample,name=k) for k in ("Alpha","Beta")],"partial":False})
        with self.board():
            def run(action,key=self.key,fields=None,expected=200):
                return self.request(action,key=key,fields=fields,expected=expected,revision=self.request()["revision"])
            run("split_preview",expected=400)
            run("pin",self.uid)
            read.assert_not_called()
            run("split_save",fields=["Alpha"],expected=400)
            run("split_preview")
            run("split_save",fields=["Gamma"],expected=400)
            run("split_save",fields=["Alpha","Alpha"],expected=400)
            result=run("split_save",fields=["Alpha","Beta"])
            a,b,parent=result["board"]
            self.assertEqual(parent["key"],self.key)
            self.assertFalse("readings" in a)
            self.assertEqual(len(result["reports"]),1)
            edit=dict(task="单独修订",done="进展",next="复测",state="active")
            run("edit",a["key"],edit)
            voted=run("rate",a["key"],"ok")
            self.assertEqual(voted["ratings"]["cards"][a["key"]]["vote"],"ok")
            self.assertIsNone(voted["ratings"]["cards"][b["key"]]["vote"])
            self.assertEqual(run("split_save",fields=[])["board"][0]["done"],self.draft["summary"])
            run("split_preview")
            after=run("split_save",fields=["Beta","Alpha"])["board"]
            self.assertEqual(after[1]["task"],"单独修订")
            self.assertEqual(after[0]["task"],"Beta")
            run("unpin")
            self.assertEqual(workspace.split_groups(self.path.parent),{})
            self.assertEqual(workspace.preferences(self.path.parent),([],{}))

    def test_pin_edit_reopen_reset_and_unpin(self):
        with self.board():
            pinned = self.request("pin", key=self.uid, revision=self.request()["revision"])
            self.assertEqual(pinned["pins"], [self.uid])
            card, = pinned["board"]
            self.assertEqual((card["key"], card["done"]), (self.key, self.draft["summary"]))
            self.assertEqual(pinned["reports"][self.uid]["insight"]["valid"], 1)
            self.brief.assert_called_once_with(self.uid,activity_report=pinned["reports"][self.uid])
            fields = dict(task="待确认", state="waiting", done="已补测试", next="等我拍板")
            changed = self.request("edit", key=self.key, fields=fields, revision=pinned["revision"])
            self.assertTrue(changed["board"][0]["edited"])
            self.assertEqual({k: changed["board"][0][k] for k in fields}, fields)
        with self.board():
            persisted = self.request()
            self.assertEqual(persisted["board"][0]["next"], "等我拍板")
            restored = self.request("reset", key=self.key, revision=persisted["revision"])
            card, = restored["board"]
            self.assertFalse(card.get("edited"))
            self.assertEqual(card["next"], self.draft["next"])
            self.assertEqual(card["state"], "active")
            removed = self.request("unpin", key=self.key, revision=restored["revision"])
            self.assertEqual(removed["board"], [])
            self.assertEqual(removed["pins"], [])
            self.assertEqual(removed["reports"], {})
            self.assertEqual(removed["recent"][0]["id"], self.uid)
        with self.board():
            self.assertEqual(self.request()["pins"], [])

    def test_lite_batch_links_only_confirmed_turns_and_keeps_feedback_after_a_switch(self):
        import project_split
        other = dict(self.chat, id=str(UUID(int=2)), title="酒店")
        self.recent.side_effect = lambda limit: [self.chat.copy(), other.copy()]
        def report(key):
            r = synthetic_report(key)
            if key == other["id"]:
                r["timeline"][0]["effort"] = "medium"
            return r
        self.stats.side_effect = report
        self.mock(project_split, "read", side_effect=lambda tid, excerpt: excerpt([
            ("user", 1, None, "看看酒店"), ("final", 1, None, "answer")]))
        with self.board():
            start = self.request()
            rev = start["revision"]
            self.assertEqual(start["mode"], "lite")
            self.request("mode", key="pro", revision=rev)
            parts = [dict(thread=c["id"],first=1,last=1) for c in [self.chat,other]]
            for item in parts:
                peek = self.request("lite_preview", key=item["thread"], revision=rev)
                self.assertEqual(peek["turns"], [dict(index=1, text="看看酒店")])
            self.assertFalse(self.request()["topics"])
            for bad in [parts[:1]*2, [parts[0],dict(parts[1],last=2)], [dict(parts[0],thread="unread")]]:
                self.request("lite_link", key="new", revision=rev, expected=400,
                             fields=dict(name="旅行", parts=bad))
            self.assertFalse(self.request()["topics"])
            result = self.request("lite_link",key="new",revision=rev,fields=dict(name="旅行",parts=parts))
            key, rev = result["selected"],result["revision"]
            self.assertEqual(len(result["stories"][key]), 2)
            self.assertFalse(result["pins"])
            self.assertNotIn("feedback",result["topics"][0])
            self.request("lite_trial", key=key, revision=rev, expected=400, fields=dict(effort="oops",vote="high"))
            vote = dict(effort="medium",vote="ok")
            self.request("lite_trial",key=key,revision=rev,fields=vote)
            self.request("lite_link",key=key,revision=rev,expected=400,fields=dict(parts=parts))
        with self.board():
            page = self.request()
            self.assertEqual(page["mode"],"pro")
            self.assertEqual(page["topics"][0]["trial"],vote)
            self.assertEqual(page["topics"][0]["count"],2)
            self.request("lite_trial",key=key,revision=page["revision"],fields=dict(effort="medium",vote="clear"))
            self.assertIsNone(self.request("refresh")["topics"][0].get("trial"))

    def test_manual_topic_from_two_windows_is_independent_of_chat_pins(self):
        other=dict(self.chat,id=str(UUID(int=2)),title="第二个窗口")
        self.recent.side_effect=lambda limit:[self.chat.copy(),other.copy()]
        with self.board():
            initial=self.request()
            rev=initial["revision"]
            for index,chat in enumerate([self.chat,other]):
                preview=self.request("topic_preview",key=chat["id"],revision=rev)
                self.assertEqual(preview["preview"]["title"],chat["title"])
                self.assertEqual(len(self.request()["topics"]),index)
                answer=self.request("topic_add",key=target if index else "new",revision=rev,
                                    fields=dict(name="搜索",first=1,last=1,thread=chat["id"]))
                target,rev=answer["selected"],answer["revision"]
            page=self.request("refresh")
            self.assertEqual(page["pins"],[])
            self.assertEqual(page["board"],[])
            self.assertEqual(len(page["topics"]),1)
            self.assertEqual(page["topics"][0]["count"],2)
            self.assertEqual(len({r["thread"] for r in page["stories"][target]}),2)
            pinned=self.request("pin",key=self.uid,revision=page["revision"])
            self.assertEqual(len(pinned["topics"]),1)
            self.assertEqual(len(pinned["board"]),1)
            self.assertEqual(pinned["board"][0]["kind"],"pin")
            removed=self.request("unpin",key=self.key,revision=pinned["revision"])
            self.assertFalse(removed["board"])
            self.assertEqual(removed["topics"][0]["count"],2)

    def test_selected_reports_cover_two_chats_without_pin_or_persistence(self):
        other=dict(self.chat,id=str(UUID(int=2)),title="另一个示例窗口")
        self.recent.side_effect=lambda limit:[self.chat.copy(),other.copy()]
        with self.board():
            initial=self.request()
            for chat in [self.chat,other]:
                report=self.request("analyze",key=chat["id"],revision=initial["revision"])
            self.assertEqual(set(report["checkup"]),{self.uid,other["id"]})
            self.assertEqual(report["periods"]["all"]["threads"],2)
            self.assertEqual(report["periods"]["all"]["fresh"],140)
            self.assertEqual(self.request(),initial)
            self.assertFalse(self.path.parent.exists())

    def test_analyze_chat_without_pinning(self):
        with self.board():
            initial = self.request()
            report = self.request("analyze", key=self.uid, revision=initial["revision"])["report"]
            self.assertEqual(report["title"], self.chat["title"])
            self.assertEqual(report["insight"]["fresh"], 70)
            self.assertEqual(report["insight"]["latest"]["model"], "fixture")
            self.assertEqual(self.request(), initial)
            self.stats.assert_called_once_with(self.uid)
            self.brief.assert_not_called()
            self.assertFalse(self.path.parent.exists())

    def test_checkup_feedback_is_local_and_revision_checked(self):
        with self.board():
            first=self.request("pin",key=self.uid,revision=self.request()["revision"])
            key=first["checkup"][self.uid][0]["sample"]
            vote=dict(key=key,fields={"outcome":"rework","cause":"reasoning"},revision=first["revision"])
            updated=self.request("checkup_vote",**vote)
            row=updated["checkup"][self.uid][0]
            self.assertEqual((row["status"],row["target"]),("up","xhigh"))
            self.request("checkup_vote",expected=400,**vote)
            after=self.request("refresh")
            self.assertEqual(after["checkup"][self.uid][0],row)
            self.assertEqual(first["ratings"],after["ratings"])

    def test_stale_edit_preserves_newer_changes_then_refreshes(self):
        with self.board():
            pin = self.request("pin", key=self.uid, revision=self.request()["revision"])
            fields = dict(task="进度核对", state="waiting", done="核对完毕", next="待确认")
            first = self.request("edit", key=self.key, fields=fields, revision=pin["revision"])
            conflict = self.request("edit", key=self.key, fields=dict(fields, next="更早的草稿"),
                                    revision=pin["revision"], expected=400)
            self.assertIn("刷新", conflict["error"])
            self.assertEqual(self.request()["revision"], first["revision"])
            current = self.request("refresh")
            self.assertEqual(current["board"][0]["next"], "待确认")
            merged = self.request("edit", key=self.key, fields=dict(fields, state="done", next=""),
                                  revision=current["revision"])
            self.assertEqual(merged["board"][0]["state"], "done")

    def test_idle_shutdown_closes_local_server(self):
        original = live_board.create
        created = []

        def idle_server(session):
            server = original(session)
            created.append(server)
            server.active -= 3601
            return server

        out = StringIO()
        with patch.object(live_board, "create", side_effect=idle_server), redirect_stdout(out):
            stopped = live_board.serve(self.path, self.args)
        self.assertEqual(stopped, {"stopped": True})
        server, = created
        self.assertEqual(json.loads(out.getvalue()), {"url": server.url, "idle_minutes": 60})
        self.assertEqual(server.socket.fileno(), -1)
        self.browser.assert_not_called()


if __name__ == "__main__":
    unittest.main()
