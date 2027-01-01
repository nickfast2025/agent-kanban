"""Synthetic RPC responses only. No real Codex process, threads or session files."""
from io import BytesIO
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import Mock, patch
import uuid

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "plugins/agent-kanban/skills/agent-kanban/scripts"))
import recent


def row(number, **fields):
    return dict({"id": str(uuid.UUID(int=number)), "updatedAt": 1_800_000_000 - number,
                 "name": "工作 " + str(number), "cwd": r"D:\private\项目",
                 "preview": "DO_NOT_USE", "summary": "DO_NOT_USE", "turns": ["DO_NOT_USE"],
                 "model": "fixture", "reasoningEffort": "high"}, **fields)


class Recent(unittest.TestCase):
    def setUp(self):
        for name, module in (("which", recent.shutil), ("Popen", recent.subprocess)):
            marker = patch.object(module, name)
            setattr(self, name, marker.start())
            self.addCleanup(marker.stop)
        self.which.return_value = "fake-codex"
        self.proc = self.Popen.return_value
        self.proc.stdin = Mock()

    def responses(self, *pages):
        messages = [{"id": 1, "result": {}}, {"method": "notification", "params": {}}]
        for number, data in enumerate(pages, 2):
            messages.append({"id": number, "result": data})
        self.proc.stdout = BytesIO(b"".join(json.dumps(m).encode() + b"\n" for m in messages))

    def calls(self):
        return [json.loads(t.args[0]) for t in self.proc.stdin.write.call_args_list]

    def test_metadata_projection_and_unknown_name(self):
        self.responses({"data": [row(1), row(2, name=None, cwd="D:\\", model=None, reasoningEffort=None),
                                 row(3, name=" ", cwd="/private/leaf/")]})
        chats = recent.list_chats()
        self.assertEqual(chats[0], {"id": row(1)["id"], "updated": 1799999999, "folder": "项目",
                                    "model": "fixture", "title": "工作 1", "effort": "high"})
        self.assertEqual((chats[1]["title"], chats[1]["folder"], chats[1]["effort"], chats[1]["model"]),
                         ("未命名对话", "D:", None, None))
        self.assertEqual((chats[2]["folder"], chats[2]["title"]), ("leaf", "未命名对话"))
        self.assertNotIn("DO_NOT_USE", str(chats))
        self.assertNotIn("private", str(chats))
        self.assertEqual([c["method"] for c in self.calls()], ["initialize", "initialized", "thread/list"])
        self.assertEqual(self.calls()[-1]["params"], {"currentAccountOnly": True, "useStateDbOnly": True,
                         "archived": False, "limit": 100, "sortKey": "updated_at"})

    def test_cursor_deduplication_and_limit(self):
        self.responses({"data": [row(1), row(2)], "nextCursor": "alpha"},
                       {"data": [row(2), row(3)], "nextCursor": "beta"},
                       {"data": [row(4), row(5)], "nextCursor": "unused"})
        self.assertEqual([t["title"] for t in recent.list_chats(4)], ["工作 1", "工作 2", "工作 3", "工作 4"])
        self.assertEqual([(c["params"]["limit"], c["params"].get("cursor")) for c in self.calls()[2:]],
                         [(4, None), (2, "alpha"), (1, "beta")])

    def test_hard_cap(self):
        self.responses(*({"data": [row(i) for i in range(n + 1, n + 101)], "nextCursor": str(n)}
                         for n in range(0, 500, 100)))
        self.assertEqual(len(recent.list_chats(900)), 500)
        self.assertEqual([t["params"]["limit"] for t in self.calls()[2:]], [100] * 5)

    def test_invalid_identifiers_expose_no_information(self):
        for value in (None, 42, "DO_NOT_USE", row(2)["id"].replace("-", "")):
            self.responses({"data": [row(1, id=value)]})
            with self.assertRaisesRegex(ValueError, "UUID"):
                recent.list_chats()
        for limit in (False, 0, -1, 1.2):
            with self.assertRaises(ValueError):
                recent.list_chats(limit)

    def test_reject_errors_instead_of_returning_partial_data(self):
        self.responses({"data": [row(1)], "nextCursor": "alpha"}, {"data": [], "nextCursor": "alpha"})
        with self.assertRaisesRegex(ValueError, "分页"):
            recent.list_chats()
        self.proc.stdout = BytesIO(b'{"id":1,"result":{}}\n{"id":2,"error":{"message":"DO_NOT_USE"}}\n')
        with self.assertRaises(ValueError) as err:
            recent.list_chats()
        self.assertNotIn("DO_NOT_USE", str(err.exception))
        self.responses()
        with self.assertRaisesRegex(ValueError, "超时"):
            recent.list_chats()
        self.which.return_value = None
        with patch.object(recent,"_desktop_cli",return_value=None), self.assertRaisesRegex(ValueError, "命令行"):
            recent.list_chats()

    def test_desktop_fallback_only_when_cli_missing(self):
        with patch.object(recent, "_desktop_cli", return_value="bundled-cli") as desktop:
            self.assertEqual(recent.codex_executable(), "fake-codex")
            desktop.assert_not_called()
            self.which.return_value = None
            self.responses({"data": [row(1)]})
            self.assertEqual(len(recent.list_chats()), 1)
            self.assertEqual(self.Popen.call_args.args[0][0], "bundled-cli")


if __name__ == "__main__":
    unittest.main()
