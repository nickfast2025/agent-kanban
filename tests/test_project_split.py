import io,json,sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"plugins/agent-kanban/skills/agent-kanban/scripts"))
import project_split as ps


def scan(*turns,preview=None):
    lines=[]
    def emit(kind,payload):
        lines.append(json.dumps(dict(type=kind,payload=payload)).encode())
    for i,(question,answer) in enumerate(turns):
        turn=str(i)
        emit("turn_context",dict(turn_id=turn))
        emit("event_msg",dict(type="user_message",message=question))
        emit("event_msg",dict(type="task_complete",turn_id=turn,last_agent_message=answer))
    result=ps.analyze(io.BytesIO(b"\n".join(lines)),preview)
    return {r["name"]:r for r in result["items"]}


from synthetic_projects import use_synthetic_projects as setUpModule


class Projects(unittest.TestCase):
    def test_rental_intent_overrides_incidental_kernel_in_answer(self):
        rows=[("user",1,None,"哪里租测试用的 GPU？"),
              ("final",1,None,"推荐 GPU 平台，方便后面实测算子。"),
              ("user",2,None,"在 云平台 跑 SIMD 算子测试"),
              ("final",2,None,"算子实测结果如下。")]
        self.assertEqual(ps.activities(rows),{"1":"GPU 租赁咨询","2":"算子性能实验"})

    def test_gpu_rental_estimate_is_not_a_benchmark(self):
        result=ps.activities([("user",7,None,"买张什么卡，跑多久"),
                              ("final",7,None,"云平台 租 GPU，按算子基准结果估算成本")])
        self.assertEqual(result,{"7":"GPU 选型与预算"})

    def test_activity_hints_do_not_expose_text_or_create_drafts(self):
        rows=[dict(type="turn_context",payload={"turn_id":"local"}),
              dict(type="response_item",payload=dict(type="message",role="assistant",phase="commentary",
                 content=[dict(type="output_text",text="private MapleDemo 已经完成 SIMD 算子基准实验")]))]
        result=ps.analyze(io.BytesIO(b"\n".join(json.dumps(x).encode() for x in rows)))
        self.assertEqual(result["items"],[])
        self.assertEqual(result["activities"],{"1":"算子性能实验"})
        self.assertNotIn("private",str(result))
        self.assertEqual(ps.activities([("user",5,None,"继续")]),{})

    def test_prototype_status_belongs_to_explicit_project(self):
        result=scan(("继续","已经实现原型。这次在 MapleDemo 的模块中实测。下一步验证消息转发。"))
        self.assertIn("原型",result["MapleDemo"]["summary"])
        self.assertIn("消息转发",result["MapleDemo"]["next"])
        self.assertFalse(scan(("继续","假设已经实现原型。这次在 MapleDemo 的模块中实测。下一步验证。")))

    def test_three_sources(self):
        got=scan(("先绕开sample。cpp","还在讨论。"),("继续","MapleDemo 已经找到优化方向。下一步验证。"),
                 preview="使用了真实的 Sample Runner 测试服务，尚未验证异常恢复。")
        self.assertEqual(got["Sample Service"]["state"],"unknown")
        self.assertEqual(got["sample.cpp"]["state"],"waiting")
        self.assertEqual(got["MapleDemo"]["index"],2)
        self.assertEqual(got["MapleDemo"]["next"],"下一步验证")

    def test_no_guessing_or_unrelated_commands(self):
        self.assertFalse(scan(("不要暂停 sample.cpp","Sample Runner 和 MapleDemo 都已更新。")))
        self.assertFalse(scan(("继续","MapleDemo 已找到密钥 PRIVATE")))
        self.assertFalse(scan(("继续","如果 CloudDemo 已经完成验证，再提交。")))
        got=scan(("继续","MapleDemo 已修复问题。CloudDemo 下一步验证。"))
        self.assertFalse(got["MapleDemo"]["next"])

    def test_other_repo_and_last_explicit_evidence(self):
        got=scan(("看下","[仓库](https://github.com/org/LimeTool)\nLimeTool 已完成修复。"),
                 ("继续","LimeTool 已正式合并。"),("继续","数据不足。"))
        self.assertEqual(got["LimeTool"]["state"],"done")
        self.assertEqual(got["LimeTool"]["index"],2)
        self.assertNotIn("github.com",str(got))
