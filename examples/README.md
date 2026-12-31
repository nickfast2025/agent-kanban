# Agent Kanban v0.15.0 · Lite + Pro · Offline demo / 离线演示

**English and Simplified Chinese are included in the same download.**

**同一个演示包内置简体中文和英文。**

## English

Unzip the demo and open **demo.html** in your browser. If you downloaded the full project, find **demo.html** at the project root. No installation, account or API key is needed.

The board starts in your browser’s language when supported. Choose **English** or **简体中文** from the globe menu at the top. Lite opens with **Chengdu trip**. Select **Chat C · Hotel** to find the original 2 PM check-in reply. Choose **Link more turns** and add the question about bags after checkout. Check **Token usage**. The trip grows from 23,010 to 24,400 tokens while all three chats still total 25,100. Try **Effort advice**, select the level you tried and rate the result.

Switch to **Pro** for the following developer examples. Its 20-second tour is available from **Quick tour**.

1. **Follow a chat.** In **Chats**, open **Order page and launch checks**. The conversation moves between a search bug and coupon rules.
2. **Follow a topic.** In **Topics**, find **Menu search** and select **Timeline & details**. Four turns from two chats follow the bug through mobile testing. Try **Edit** and then **View source**. The original exchange stays intact.
3. **Adjust the suggestion.** Select **Use less**. The card explains why the next suggestion changes from `high` to `medium`. Select **Undo** to restore it. The board never changes your model settings.
4. **Check usage.** Open **Token manager → Model review**. The six sample chats total **160,880 tokens**. The **Menu search** topic covers **43,781** of those tokens. Both counts include cached input.
5. **Trace an effort change.** In **By topic**, open **Shift history** for **Gallery load time**. Click a point to see the task and turn. Four turns form three stages because the last two share the same model and effort. Try editing a reason. This note leaves the suggestion unchanged.

| Stage | Reason for change | Tokens including cache | Tokens excluding cache |
| --- | --- | ---: | ---: |
| Nova · high | Starting setting | 13,841 | 4,561 |
| Nova · xhigh | Task difficulty | 22,504 | 6,504 |
| Breeze · medium | Quota | 31,825 | 5,885 |
| **Total** | | **68,170** | **16,950** |

The data is fictional. The JSON export covers Pro only. The page already includes the examples in `sample-data.json`. You can inspect the file without importing it. Reload to reset changes. Use **Feedback** to draft a message. Nothing is posted automatically.

## 简体中文

解压演示包，用浏览器打开 **demo.html**。如果下载的是完整项目，请在项目根目录找到 **demo.html**。无需安装、登录或填写密钥。

首次打开时，界面根据浏览器语言显示。点顶部的地球图标，选择「简体中文」或「English」。普通版默认打开「成都旅行」。点「窗口 C · 酒店」查看下午两点入住的原文。点「添加对话片段」，勾选退房后寄存行李的问题并确认。到「用量统计」查看主题从 23,010 变成 24,400 Token，三个窗口总量仍为 25,100。再到「换挡建议」选择试过的档位，给出反馈。

切到「专业版」查看下面的开发案例，也可以从「用法演示」重看 20 秒导览。

1. **看完整窗口。** 在「按对话」里打开「点单页联调与上线检查」。同一窗口交替讨论了搜索问题和优惠券规则。
2. **追踪同一主题。** 在「按主题」里找到「菜单搜索」，点「脉络与详情」。这里串起了两个窗口里的四轮讨论，一直追踪到手机端验证。试试「微调」，再点「查看原文」，原始问答保持不变。
3. **调整换挡建议。** 点「再省一点」，卡片会解释下次为什么建议从 `high` 降到 `medium`。点「撤销」即可恢复。看板不会更改你的模型设置。
4. **核对用量。** 打开「Token 管家 → 模型复盘」。六条示例对话合计 **160,880 个 Token**，其中「菜单搜索」主题占 **43,781 个**。两项均含缓存输入。
5. **回看换挡轨迹。** 在「按主题」里打开「相册首屏性能」的「换挡轨迹」。点折线上的点，查看对应的任务和轮次。最后两轮的模型和推理档位相同，所以四轮分为三个阶段。试着修改换挡原因，推荐会保持不变。

| 阶段 | 换挡原因 | 含缓存输入的 Token | 扣除缓存输入的 Token |
| --- | --- | ---: | ---: |
| Nova · high | 起始配置 | 13,841 | 4,561 |
| Nova · xhigh | 任务难度 | 22,504 | 6,504 |
| Breeze · medium | 额度 | 31,825 | 5,885 |
| **合计** | | **68,170** | **16,950** |

演示数据均为虚构。JSON 文件单独列出专业版示例。网页已内置示例，`sample-data.json` 供单独查看，无需导入。刷新页面即可还原。点「留言合作」可以起草反馈，页面不会自动发送。
