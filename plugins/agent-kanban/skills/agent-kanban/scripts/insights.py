"""Explain thread_stats metadata without estimating charges or judging answer quality."""


def _count(value):
    return value if type(value) is int and 0 <= value < 2**63 else None


def _usage(record):
    inputs, cached, output = (_count(record.get(k)) for k in
                              ("input_tokens", "cached_input_tokens", "output_tokens"))
    if inputs is not None and cached is not None and cached > inputs:
        cached = None
    remaining = inputs - cached if inputs is not None and cached is not None else None
    # Reasoning is already included in output. This volume is not a price.
    fresh = remaining + output if remaining is not None and output is not None else None
    return {"fresh": fresh, "fresh_input": remaining, "output": output, "cached": cached}


def _complete_turn(row):
    index, model, effort = _count(row.get("index")), row.get("model"), row.get("effort")
    if (row.get("status") != "completed" or not index
            or not isinstance(model, str) or not model.strip() or model == "mixed" or effort == "mixed"):
        return None
    usage = _usage(row)
    if usage["fresh"] is None or ("total_tokens" in row and _count(row["total_tokens"]) is None):
        return None
    return {"index": index, "model": model, "effort": effort,
            "input": usage.pop("fresh_input"), **usage}


def _suggest(result, timeline, valid):
    # Screening thresholds only. Neither the number of turns nor a high setting
    # tells us whether the user accepted the answer or would save money.
    fresh, inputs = result["fresh"], result["fresh_input"]
    if fresh is not None and fresh >= 8000 and inputs * 4 >= fresh * 3:
        return ("先精简输入", "下次只提供相关文件的改动和报错片段，按需再补背景。",
                f"累计扣除缓存后，未缓存输入占 {inputs * 100 // fresh}%（{inputs:,} 个 Token）。")
    last = timeline[-5:]
    stops = sum(t.get("status") == "aborted" for t in last)
    if stops >= 2:
        return ("先查有没有重复做", "继续前，先核对已有改动和测试结果，确认哪些步骤可以跳过。",
                f"最近 {len(last)} 轮有 {stops} 轮中断，是否重复执行还需核对。")
    peak = result["peak"]
    if peak and peak["fresh"] >= 8000 and peak["input"] * 4 >= peak["fresh"] * 3:
        return ("精简单轮输入", f"回看第 {peak['index']} 轮，把长日志换成相关报错片段再试。",
                f"第 {peak['index']} 轮未缓存输入占这轮扣除缓存后用量的 {peak['input'] * 100 // peak['fresh']}%。")
    strong = sum(r["effort"] in ("xhigh", "ultra") for r in valid)
    if strong >= 3 and strong * 3 >= result["turns"] * 2 and not stops:
        return ("核对高档位用量", "在「模型体检」查看逐轮依据和用量，先确认哪些工作需要高强度推理。",
                f"{len(valid)} 轮可核对记录中，有 {strong} 轮设为高强度。单看配置无法判断是否浪费。")
    if peak and peak["fresh"]:
        return ("回看用量最高的一轮", f"先看第 {peak['index']} 轮完成了什么，再判断同类任务是否值得换档。",
                f"可核对的 {len(valid)} 轮中，第 {peak['index']} 轮扣除缓存后用量最高。")
    return ("先补一轮完整记录", "完成一个能验收的小任务后，再打开面板检查这一轮的用量。",
            f"共 {result['turns']} 轮，能核对完整用量和模型的有 {len(valid)} 轮。")


def analyze(thread: dict) -> dict:
    """Use the cumulative counters independently of the attributable subset."""
    timeline = thread.get("timeline") or []
    turns = _count(thread.get("turns"))
    turns = len(timeline) if turns is None else turns
    groups = thread.get("models") or []
    if timeline:
        high = sum(r.get("effort") in ("xhigh", "ultra") for r in timeline)
    else:
        high = sum(_count(g.get("turns")) or 0 for g in groups if g.get("effort") in ("xhigh", "ultra"))
    valid = [turn for row in timeline if (turn := _complete_turn(row)) is not None]
    result = dict(_usage(thread.get("usage") or {}), high=high, turns=turns, valid=len(valid),
                  latest=max(valid, key=lambda r: r["index"], default=None),
                  peak=max(valid, key=lambda r: (r["fresh"], r["index"]), default=None))
    result["focus"], result["advice"], result["reason"] = _suggest(result, timeline, valid)
    return result
