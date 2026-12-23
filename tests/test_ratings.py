"""No real board, chat, or usage database is read by these tests."""
from copy import deepcopy
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "plugins/agent-kanban/skills/agent-kanban/scripts"))
import ratings


def card(key, fresh=500, **fields):
    base = dict(key="topic:" + key, task="刷新 GitHub PR", thread="thread-private-" + key,
                done="private progress", next="private next", difficulty="simple", scope="private criteria",
                turns=[1], readings=[dict(index=1, fresh=fresh, model="model-test")])
    return dict(base, **fields)


class Ratings(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve() / "记录"
        self.data = {"board": [], "reports": {}}

    def rate(self, row, vote="ok"):
        self.data["board"] = [c for c in self.data["board"] if c["key"] != row["key"]] + [row]
        ratings.set_vote(self.root, self.data, row["key"], vote)
        return self.read(row)

    def read(self, row):
        return ratings.build(self.root, self.data)["cards"][row["key"]]

    def test_first_use_read_only_classification_and_invalid_writes(self):
        self.data["board"] = [card("a"), card("b", task="备份工作目录"),
                              card("c", task="开发本地插件"), card("d", task="修复合并冲突")]
        actual = ratings.build(self.root, self.data)
        self.assertEqual([v["mode"] for v in actual["cards"].values()], ["save", "save", "balance", "deep"])
        self.assertEqual(actual["history"], [])
        for key, vote in (("topic:a", "wrong"), ("topic:404", "ok"), ("../wrong", "miss")):
            with self.assertRaises(ValueError):
                ratings.set_vote(self.root, self.data, key, vote)
        ratings.set_vote(self.root, self.data, "topic:a", "clear")
        self.assertFalse(self.root.exists())

    def test_title_variants_user_override_and_failure_are_not_depth_votes(self):
        self.data["board"] = [card("sample", task="SampleRepo · 核对 PR #42"),
                              card("editor", task="Demo Editor · PR 状态查询"),
                              card("codex", task="开发菜单组件")]
        cards = ratings.build(self.root, self.data)["cards"]
        self.assertEqual([c["kind"] for c in cards.values()], ["PR刷新", "PR刷新", "开发"])
        self.assertEqual(self.rate(card("a"), "fail")["mode"], "save")
        self.data["overrides"] = {"PR刷新": "deep"}
        self.assertEqual(self.rate(card("b"), "less")["mode"], "balance")
        self.data["overrides"] = {"PR刷新": "save"}
        self.assertEqual(self.rate(card("b"), "ok")["mode"], "deep")
        self.data["overrides"] = {"PR刷新": "xhigh"}
        self.assertEqual(self.rate(card("c"), "fail")["mode"], "deep")
        history = ratings.build(self.root, self.data)["history"]
        self.assertEqual([h["mode"] for h in history], ["deep", "deep", "save"])

    def test_revote_retains_original_strategy_and_clear_undoes(self):
        row = card("a")
        self.assertEqual(self.rate(row, "miss")["mode"], "balance")
        self.assertEqual(self.rate(row, "miss")["mode"], "balance")
        self.rate(row, "less")
        data = ratings.build(self.root, self.data)
        self.assertEqual(len(data["history"]), 1)
        self.assertEqual(data["preferences"][0]["n"], 1)
        self.assertEqual(data["history"][0]["mode"], "save")
        self.assertEqual(data["cards"][row["key"]]["vote"], "less")
        self.assertEqual(self.rate(row, "clear")["vote"], None)
        self.assertEqual(ratings.build(self.root, self.data)["history"], [])

    def test_ratings_dont_mutate_cards_or_persist_conversation_text(self):
        row = card("one", task="private PR刷新", saved="2024-01-01")
        self.data["board"] = [row]
        original = deepcopy(self.data)
        ratings.set_vote(self.root, self.data, row["key"], "ok")
        self.assertEqual(ratings.build(self.root, self.data)["history"][0]["title"], row["task"])
        self.assertEqual(self.data, original)
        self.assertEqual([p.name for p in self.root.iterdir()], ["ratings.sqlite3"])
        self.assertNotIn(b"private", (self.root / "ratings.sqlite3").read_bytes())

    def test_only_complete_selected_readings_no_cumulative_imputation(self):
        row = card("work", turns=[1, 2])
        self.data["board"] = [row]
        self.data["reports"][row["thread"]] = {"usage": {"total_tokens": 500000},
                                              "insight": {"fresh": 300000}}
        for readings in (None, [], [dict(index=1, fresh=1)], [dict(index=1, fresh=2)] * 2,
                         [dict(index=1, fresh=True), dict(index=2, fresh=1)]):
            row["readings"] = readings
            self.assertIsNone(self.read(row)["fresh"])
        row["readings"] = [dict(index=2, fresh=4), dict(index=1, fresh=0)]
        self.assertEqual(self.read(row)["fresh"], 4)

    def test_same_chat_same_readings_survive_refresh_but_metadata_changes_reset(self):
        row = card("pin", saved=123)
        row["key"] = "pin:abc"
        self.rate(row)
        row["saved"] = 456
        self.assertEqual(self.read(row)["vote"], "ok")
        row["scope"] = "updated"
        self.assertIsNone(self.read(row)["vote"])
        self.rate(row, "less")
        self.assertEqual(len(ratings.build(self.root, self.data)["history"]), 1)
        row["readings"][0]["model"] = "other"
        self.assertIsNone(self.read(row)["vote"])
        row["readings"] = [dict(index=2, fresh=500, model="model-test")]
        row["turns"] = [2]
        self.assertIsNone(self.read(row)["vote"])
        self.assertIsNone(self.rate(row)["baseline"])

    def test_only_earlier_independent_matching_accepted_cards_are_comparable(self):
        self.rate(card("old1", 80, saved=10))
        self.rate(card("old2", 120, saved=20), "less")
        small = self.rate(card("old3", 100, saved=21))
        self.assertEqual((small["n"], small["baseline"], small["diff"]), (2, None, None))
        self.rate(card("outside", 300, saved=40))
        self.rate(card("failed", 5), "fail")
        self.rate(card("missed", 10), "miss")
        self.rate(card("diff", 1000, difficulty="hard"))
        self.rate(card("scope", 5000, scope="other"))
        self.rate(card("missing", 5000, scope=""))
        self.rate(card("otherCategory", 700, task="项目备份"))
        self.rate(card("otherModel", readings=[dict(index=1, fresh=40, model="b")]))
        self.rate(card("shared", thread="same", fresh=10000))
        self.rate(card("mixed", turns=[1, 2], readings=[dict(index=1, fresh=5, model="a"),
                                                       dict(index=2, fresh=7, model="b")]))
        target = card("current", 70, saved=30, thread="same")
        self.assertIsNone(self.rate(target, "fail")["diff"])
        self.assertIsNone(self.rate(target, "miss")["diff"])
        good = self.rate(target, "ok")
        self.assertEqual((good["n"], good["baseline"], good["diff"]), (3, 100, 30))
        self.rate(card("future", 50, saved=25))
        self.assertEqual(self.read(target)["baseline"], 100)
        self.rate(card("failed", 5), "ok")
        self.assertEqual(self.read(target)["n"], 3)
        self.assertLess(self.rate(card("expensive", 3000))["diff"], 0)

    def test_overlap_not_counted_twice_and_no_equivalence_from_a_label(self):
        self.rate(card("first", 111, thread="shared"))
        self.rate(card("overlap", 111, thread="shared"))
        candidate = card("another", 100, thread="shared", turns=[2],
                         readings=[dict(index=2, fresh=100, model="model-test")])
        self.assertEqual(self.rate(candidate)["n"], 1)
        for kwargs in ({"difficulty": ""}, {"scope": ""}, {"readings": [dict(index=1, fresh=1)]}):
            row = card("unscoped", **kwargs)
            self.assertIsNone(self.rate(row)["baseline"])
