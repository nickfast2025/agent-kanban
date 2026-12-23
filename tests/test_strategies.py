import unittest,sys,tempfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"plugins/agent-kanban/skills/agent-kanban/scripts"))
import token_hub as hub, portable, ratings

class Strategies(unittest.TestCase):
    def setUp(self):
        ctx=tempfile.TemporaryDirectory()
        self.addCleanup(ctx.cleanup)
        self.root=Path(ctx.name)
        self.data=dict(board=[],reports={},warnings=[])

    def test_empty_and_saved(self):
        hub.enrich(self.root,self.data)
        self.assertEqual({p["kind"] for p in self.data["ratings"]["preferences"]},set(ratings.DEFAULTS))
        hub.change(self.root,self.data,"strategy","开发",dict(mode="deep",model="pro",effort="high"))
        hub.enrich(self.root,self.data)
        self.assertEqual(self.data["strategies"]["开发"]["effort"],"high")
        self.assertEqual(self.data["overrides"]["开发"],"deep")

    def test_preserve_history(self):
        hub.change(self.root,self.data,"add_kind","周报",None)
        plan=dict(title="本周",kind="周报",mode="balance",source="codex",difficulty="normal",scope="重点")
        portable.change(self.root,"new_task","",plan)
        hub.change(self.root,self.data,"remove_kind","周报",None)
        self.assertEqual(portable.list_tasks(self.root)[0]["kind"],"周报")
        with self.assertRaises(ValueError):
            portable.change(self.root,"new_task","",plan)

    def test_invalid(self):
        for name in ("PR 刷新","__proto__","", "a"*25):
            with self.assertRaises(ValueError):
                hub.change(self.root,self.data,"add_kind",name,None)
