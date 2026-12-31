// The live board saves one preference outside the repository. The offline demo
// carries the language in its URL so it never needs storage or a network call.
function initialLanguage(){
 const choice=inline?null:new URLSearchParams(location.search).get('lang');
 const fragment=inline?null:location.hash.match(/^#lang=(en|zh-CN)(?:&|$)/)?.[1];
 const preferred=fragment||choice||data.language||navigator.language||'zh-CN';
 return /^zh(?:-|$)/i.test(preferred)?'zh-CN':'en';
}
let language=initialLanguage();
const isEnglish=()=>language==='en';
const tr=(zh,en)=>isEnglish()?en:zh;

// Only use this catalog for system messages. User text stays in its source language.
const systemLabels={
 "手动修订": "Edited",
 "项目草稿": "Project draft",
 "手动便签": "Manual note",
 "自动草稿": "Auto draft",
 "专题复盘": "Topic review",
 "手动断点": "Manual checkpoint",
 "模拟记录": "Sample",
 "待核对": "To check",
 "暂缓": "Paused",
 "问题": "Question",
 "初试": "First test",
 "原型": "Prototype",
 "验证范围": "Test coverage",
 "本地验证": "Local check",
 "草稿": "Draft",
 "进展": "Progress",
 "方向": "Approach",
 "合并": "Merged",
 "发布": "Release",
 "讨论": "Discussion",
 "关联讨论": "Linked discussion",
 "当时记录": "Original record",
 "待补充摘要": "No summary yet",
 "专题关联记录": "Linked topic",
 "阶段结果": "Milestone",
 "当前进度": "Current progress",
 "最终答复": "Final reply",
 "用户要求": "User request",
 "开场材料 · 待核对": "Opening context · Needs review",
 "暂停": "Paused",
 "已暂缓，等待重新确认方向": "Paused pending a decision on next steps",
 "重新确认方向后再继续": "Confirm the approach before continuing",
 "调试": "Debugging",
 "资料整理": "Organize materials",
 "代码开发": "Development",
 "开发": "Development",
 "备份": "Backup",
 "评测": "Evaluation",
 "其他": "Other",
 "方案分析": "Analysis",
 "PR刷新": "PR update",
 "PR 刷新": "PR update",
 "周报整理": "Weekly report",
 "实验结果解读": "Interpret results",
 "GPU 兼容性核对": "GPU compatibility",
 "PR 状态查询": "PR status",
 "GPU 租赁咨询": "GPU rental",
 "GPU 环境核对": "GPU environment",
 "云主机操作指引": "Cloud setup",
 "算子性能实验": "Kernel benchmark",
 "GPU 选型与预算": "GPU selection and cost",
 "算子优化方案": "Kernel optimization",
 "推理部署讨论": "Inference deployment",
 "推理原理学习": "Inference concepts",
 "PR 跟进": "PR follow-up",
 "测试验证": "Testing",
 "问题排查": "Troubleshooting",
 "对话任务": "Chat task",
 "未命名对话": "Untitled chat",
 "简单": "Simple",
 "常规": "Standard",
 "复杂": "Complex",
 "节省": "Light",
 "均衡": "Balanced",
 "深度": "Deep",
 "未知": "Unknown",
 "已恢复原卡片，项目修订仍保留。": "Original card restored. Project edits are preserved.",
 "已移除自定义类型，历史任务保留。": "Custom type removed. Previous tasks are preserved.",
 "请选择 1 至 12 个项目。": "Select 1 to 12 projects.",
 "已按项目显示，原对话保持不变。": "Showing projects. The original chat is unchanged.",
 "已添加，输入一句话时会识别该类型。": "Added. New requests can match this type.",
 "请填写标题和进度或下一步。": "Enter a title and either progress or a next step.",
 "已在预览中修改。刷新后还原。": "Preview updated. Reload to reset.",
 "找不到这段示例。": "This sample could not be found.",
 "请填写阶段和摘要。": "Enter a stage and summary.",
 "本次操作需要本机版。": "This action needs the local board.",
 "请选择示例中的完整轮次。": "Select complete turns in the demo.",
 "请输入 1 到 24 个字的主题名。": "Enter a topic name with 1–24 characters.",
 "已有同名主题，请选「并入已有主题」。": "This topic exists. Select “Add to” instead.",
 "请先选择要关联的主题。": "Select a topic first.",
 "这个主题已包含所选轮次，请另选片段。": "These turns are already linked. Select different turns.",
 "离线演示不连接本机工具。": "The offline demo has no connection to local tools.",
 "请先打开本机交互版。": "Open the local board first.",
 "操作失败，请刷新后重试。": "Action failed. Refresh and try again.",
 "正在刷新本机记录…": "Refreshing local records…",
 "正在本机整理对话片段…": "Preparing excerpts locally…",
 "正在读取这条对话的用量…": "Reading usage for this chat…",
 "正在更新…": "Updating…",
 "已刷新": "Refreshed",
 "进度已保存在本机": "Progress saved locally",
 "已恢复原卡片": "Restored the original card",
 "已移出，原对话保留": "Removed from the board. The original chat is unchanged.",
 "已加入对话卡": "Chat card added",
 "已导入用量": "Usage imported",
 "已移除快照": "Snapshot removed",
 "本机服务未响应，请重新运行 Start-Local.cmd。": "The local service did not respond. Restart Start-Local.cmd.",
 "轮次更新失败，保留上次读数。": "Refresh failed. Showing the last readings.",
 "缺少可核对的模型配置或完整用量，暂不推荐档位。": "No suggestion yet. Model settings or usage readings are incomplete.",
 "轮次配置和请求用量里的模型名不同，先核对来源，不归因于推理档位。": "The model in the usage record differs from the turn configuration. Check the source before changing effort.",
 "存在工具、权限或环境阻碍。先排除阻碍，再判断档位。": "Resolve tool, permission or environment issues before adjusting effort.",
 "先补齐缺少的输入、报错或验收要求，再按原配置复测。": "Supply the missing input, error or acceptance criteria, then retry at the same level.",
 "需求有变，先明确新的完成标准。不能据此推断原档位不足。": "The task changed. Clarify the new requirements before assessing the previous effort level.",
 "返工或未解决可能有多种原因。补充原因后再判断是否要升档。": "What caused the rework or blockage? That helps decide whether to raise effort.",
 "已在最高档仍有判断或实现偏差，建议拆分任务并独立核验。": "This was already at maximum effort. Split the work and verify it independently.",
 "你反馈判断或实现有偏差。下次同样条件下试高一档，核对返工和验收结果。": "You reported a reasoning or implementation error. Try one level higher next time and check whether it reduces rework.",
 "答复提到了尚未解决的问题，需确认真实结果和原因。": "The reply mentions an open issue. Confirm the outcome and cause.",
 "涉及实际变更或费用，先保留人工核验，暂不给降档建议。": "This task involves changes or costs. Keep the manual checks before considering lower effort.",
 "既有查询也有测试或实测线索，请先确认是否还有验证工作。": "This turn involved both a lookup and testing. Check for remaining verification work.",
 "你确认一次搞定。当前配置可作为下次的起点，尚不能证明它最省。": "You confirmed success on the first try. Start here next time. A lower setting may also work.",
 "涉及实现或验证，答复中有测试或实验结果。先保留当前档位，仍需你验收。": "The reply includes test results. Keep this level for now and verify the outcome.",
 "任务可能涉及实现或验证。仅凭 low 无法判断能力不足，请确认是否返工。": "This may involve implementation or testing. Confirm whether low effort caused rework.",
 "仅有配置和用量，无法判断档位是否合适。可补充完成情况。": "Settings and token counts alone cannot determine the right effort. Record the outcome.",
 "备选平台查询，保留配置、价格出处和库存核实步骤。": "Check alternatives, configuration, price sources and availability.",
 "先估配置与时长，保留预算假设和硬件兼容性核对。": "Estimate capacity and duration. Include budget assumptions and a hardware compatibility check.",
 "只查新增评论、检查和合并状态，发现异常再展开。": "Check for new comments, checks and merge status. Investigate only if something changed.",
 "先给出概念和一个例子，仍不清楚再展开。": "Start with the concept and one example. Go deeper if needed.",
 "只定位操作入口，实际开机、扣费前另行确认。": "Find the controls first. Confirm before starting an instance or incurring charges.",
 "根据已有结果解释结论和测试边界，不重跑实验。": "Explain the findings and limits using existing results without rerunning the experiment.",
 "模型体检的完成反馈暂不可读。": "Turn feedback is temporarily unavailable.",
 "请在具体卡片里反馈。": "Give feedback on a specific card.",
 "请先刷新体检结果。": "Refresh turn records first.",
 "请选择完成情况和对应原因。": "Select an outcome and its cause.",
 "请选择脉络节点。": "Select a timeline entry.",
 "这段脉络已经变化，请刷新后重试。": "The timeline changed. Refresh and try again.",
 "无法核对这条来源，请打开原对话。": "Could not verify this source. Open the original chat.",
 "阶段需填 1–16 个字，摘要需填 1–320 个字。": "Enter a stage of 1–16 characters and a summary of 1–320 characters.",
 "本次未能读取对话进度": "Could not read progress for this chat",
 "进度和用量均未取得，请刷新后重试": "Progress and usage are unavailable. Refresh and try again.",
 "最近记录中没有可用的进度草稿": "No draft found in recent records",
 "已读取用量，未取得可提炼的文字": "Usage is available. There is no text to summarize.",
 "当前列表中找不到这条对话": "Chat missing from recent chats",
 "未读取原对话，请核对账号和最近列表": "Check your account and recent chats.",
 "对话暂不在最近列表": "Chat not in recent list",
 "暂无可提炼的进度": "No progress to summarize yet",
 "未提取到可用信息": "No information available",
 "近期对话暂不可读，保留本地断点": "Recent chats are unavailable. Local checkpoints are preserved.",
 "模型记录暂不可读": "Model records are unavailable.",
 "自动保存状态暂不可读": "Autosave status is unavailable.",
 "对话进度暂不可读": "Chat progress is unavailable.",
 "未能取得指定对话的统计，未估算用量": "Usage is unavailable for this chat.",
 "专题卡片暂不可读，仍可查看断点": "Topic cards are unavailable. You can still open checkpoints.",
 "看板设置暂不可读，未提取关注对话": "Board settings are unavailable. Tracked chats could not be loaded.",
 "项目拆分暂时无法更新，已保留你的选择和修订。": "Project split could not be refreshed. Your selections and edits are preserved.",
 "主题关联暂不可读，请刷新看板。": "Topic links are unavailable. Refresh the board.",
 "话题脉络暂不可用。": "Timeline temporarily unavailable.",
 "部分话题来源暂时不在本机最近列表或无法读取，关联已保留。": "Some sources are missing from recent chats or unreadable. Their links are preserved.",
 "Token 管家的本地记录暂不可读": "Local usage records are unavailable.",
 "多工具任务暂不可读，请检查本机记录。": "Tool tasks are unavailable. Check local records.",
 "请选择片段。": "Choose an excerpt.",
 "请选择 1 到 100 个连续轮次。": "Select 1–100 consecutive turns.",
 "只可关联已结束的完整轮次，请避开中断或缺失的轮次。": "Only completed turns can be linked. Exclude any missing or interrupted turns.",
 "暂时无法载入已关联的对话。": "Could not load the linked chat.",
 "主题名请用 1 到 24 个字，可包含空格、点、加号或短横线。": "Use 1–24 characters. Spaces, dots, plus signs and hyphens are allowed.",
 "请重新选择主题。": "Choose the topic again.",
 "这个主题已包含其中部分轮次，只需添加新的片段。": "Some turns are already in this topic. Add only new turns.",
 "已达 200 个本机片段，请先移除不需要的关联。": "The board already holds 200 excerpts. Remove unused links first.",
 "未找到本机 Codex 命令行。": "Codex CLI was not found on this computer.",
 "Codex 未返回线程信息或查询超时。": "Codex returned no chat information or the request timed out.",
 "Codex 未返回本地线程文件，无法统计。": "Codex returned no local chat file for usage analysis.",
 "指定线程没有匹配的本机 sessions 文件，未读取其他线程。": "No matching local session file. No other chats were read.",
 "没有可统计的轮次配置。": "No turn settings are available.",
 "有结束事件未找到对应的轮次配置。": "Some completed events could not be matched to turn settings.",
 "没有可用的累计用量。": "No cumulative usage is available.",
 "请指定一个完整的 Codex 线程 UUID。": "Provide a complete Codex chat UUID.",
 "线程不存在、未保存或不可访问。": "Chat missing, unsaved or inaccessible.",
 "无法核实本机对话文件头。": "Could not verify the local chat file header.",
 "本机对话文件头与所选对话不匹配。": "The local file does not match this chat.",
 "轮次边界重复或顺序不明，相关差量留空。": "Duplicate or unordered turns have no usage delta.",
 "存在重叠轮次，相关差量留空。": "Overlapping turns have no usage delta.",
 "部分结束记录缺少对应的开始边界。": "Some completed turns are missing a start event.",
 "部分用量无法对应唯一轮次，相关差量留空。": "Usage deltas are blank for readings that cannot be matched to a single turn.",
 "累计用量出现倒退，相关轮次差量留空。": "The cumulative counter fell. Affected turn deltas are blank.",
 "部分轮次的请求与累计读数不一致，未用于对照。": "Some request counts disagree with the cumulative readings. Those turns were excluded.",
 "部分已完成轮次无法确定完整用量，未按零计算。": "Some completed turns have incomplete usage. Missing readings are not counted as zero.",
 "读取本地线程元数据失败。": "Could not read local chat metadata.",
 "仅支持本机工作目录。": "Only local working directories are supported.",
 "有超长元数据行被跳过，统计可能不完整。": "Long metadata lines were skipped. Totals may be incomplete.",
 "已跳过不完整的记录。": "Incomplete records were skipped.",
 "已跳过格式异常的记录。": "Malformed records were skipped.",
 "部分轮次缺少可验证的起始累计值，差量留空。": "Turn deltas are blank where the initial reading could not be verified.",
 "部分用量事件缺少累计值，采用最后可用的累计记录。": "Some totals are missing. Showing the last available cumulative reading.",
 "已忽略缺少轮次标识的配置或开始事件。": "Configuration and start events without a turn ID were skipped.",
 "部分结束事件缺少轮次标识，按事件计数，可能重复。": "Some end events have no turn ID. Counting these events may include duplicates.",
 "部分轮次结束状态冲突，采用最后记录。": "Where turn statuses conflict, the last record is used.",
 "部分配置不能识别，已忽略。": "Unrecognized settings were skipped.",
 "部分累计用量缺失或异常，未知值未按零计算。": "Some cumulative readings are missing or invalid. Missing values do not count as zero.",
 "累计用量出现倒退，仅展示最后一条累计记录。": "The counter fell. Only the latest cumulative record is shown.",
 "同一轮存在多个结束时间，未归入日历统计。": "Turns with multiple end times are excluded from calendar totals.",
 "不支持的界面语言": "Unsupported interface language",
 "请求格式不正确": "Invalid request format",
 "看板已更新，请刷新后再试": "The board changed. Refresh and try again.",
 "请先选一项": "Choose an item first.",
 "请选择操作": "Choose an action.",
 "这个文件已关联任务，不能重复导入": "This file is already linked and cannot be imported again.",
 "本次操作未完成，请刷新后重试": "Refresh and try again.",
 "本机没有可提取的已完成轮次，未加入看板。": "No complete local turns were found. The chat was not added.",
 "请选择最近列表中已关注的对话。": "Select a tracked chat from recent chats.",
 "请先预览这条对话的拆分结果。": "Preview the split first.",
 "请先在已关注的对话中选择拆分项目。": "Select projects from a tracked chat first.",
 "只能操作看板内的项目": "Only board items are supported.",
 "请选择统计时间": "Select a time range.",
 "最近答复，未找到明确的任务结论": "Latest reply without a clear conclusion",
 "最近用户请求，尚未见对应最终答复": "Latest request without a final reply",
 "末轮没有可用的最终答复": "No final reply in the last turn",
 "暂无明确的完成记录": "No confirmed outcome",
 "最终答复中有明确等待事项": "The final reply identifies a dependency.",
 "最终答复中仍有待办或未通过项": "The final reply mentions open tasks or failed checks.",
 "最终答复明确说明任务完成": "The final reply confirms completion.",
 "请从已加入看板的对话中选择。": "Select a chat from the board.",
 "暂时无法核对这条对话，请刷新后重试。": "Refresh to retry checking this chat.",
 "请选择已读取用量的对话": "Choose a chat with usage readings.",
 "请选择本次任务的 1 至 100 个连续轮次": "Choose 1–100 consecutive turns for this task.",
 "这些轮次的用量不全，请先刷新对话": "Usage is incomplete. Refresh the chat first.",
 "所选轮次未完成或用量不完整，请核对范围": "Check the range for incomplete turns or readings.",
 "外部用量需来自对应的工具。Codex 请选择本机对话。": "Import usage from the matching tool. For Codex, choose a local chat.",
 "请刷新最近对话列表。": "Refresh recent chats.",
 "Codex 未返回对话索引或查询超时。": "The Codex chat index was unavailable or timed out.",
 "读取 Codex 本地对话索引失败，请检查客户端是否可用。": "Could not read the local chat index. Check the Codex client.",
 "Codex 未能读取当前账号的本地对话索引，请检查客户端版本和登录状态。": "The local chat index is unavailable. Check the client version and sign-in status.",
 "最多同时关注 12 条对话，请先移出一条": "Remove a chat before adding more. The limit is 12 tracked chats.",
 "请从已核对的项目中选择，最多同时显示 12 张卡片。": "Choose verified projects. A maximum of 12 cards can be shown.",
 "只能拆分已关注的对话。": "Only tracked chats can be split.",
 "请先确认进度状态": "Confirm the task status first.",
 "请填写标题和进度或下一步": "Enter a title and either progress or a next step.",
 "卡片内容过长或含有换行": "The text is too long or contains line breaks.",
 "已导入同一文件，没有重复记录": "Already imported. No duplicate was created.",
 "已有这个任务类型。": "This task type already exists.",
 "类型名称限 1–24 个字，请使用文字或数字开头。": "Use 1–24 characters, beginning with a letter or number.",
 "无效的反馈": "Invalid feedback.",
 "无效的用量文件": "Invalid usage file.",
 "未提取到后续动作": "No next step found",
 "暂未提取到后续动作": "No next step found",
 "未知任务操作": "Unknown task action.",
 "缺少信息": "Missing information",
 "所选对话": "Selected chat"
};
function uiText(value){
 if(!isEnglish()||typeof value!=='string')return value;
 if(Object.hasOwn(systemLabels,value))return systemLabels[value];
 for(const [suffix,en] of routineEndings){
  if(value.endsWith(suffix)){
   const head=value.slice(0,-suffix.length);
   if(Object.hasOwn(systemLabels,head))return systemLabels[head]+' '+en;
  }
 }
 return value.replace(/^本地第 (\d+) 轮 · (最终答复|用户要求|用户请求|用户消息|最终回复)$/,(_,n,type)=>'Local turn '+n+' · '+(type.startsWith('用户')?'User request':'Final reply'))
   .replace(/^手动断点 · 第 (\d+) 版$/,'Manual checkpoint · v$1')
   .replace(/^第 (\d+) 轮$/,'Turn $1');
}
const routineEndings=[
 [' 下次先试 medium，达不到要求再升档。','Try medium next time. Raise it if needed.'],
 [' 当前已用较低档，先核对结果。','Effort is already low. Check the result first.']
];
function updateLanguageUI(){
 el.lang=language;
 if(!inline){
  document.documentElement.lang=language;
  document.title=(data.demo?tr('离线演示','Offline demo'):tr('AI 任务看板','Codex assistant'))+' · Agent Kanban';
 }
 el.setAttribute('aria-label',tr('Agent Kanban 任务看板','Agent Kanban task board'));
 const picker=el.querySelector('[data-language]');
 picker.value=language;
 picker.setAttribute('aria-label',tr('界面语言','Interface language'));
 ui('counts').setAttribute('aria-label',tr('项目状态','Task status'));
 ui('tail').setAttribute('aria-label',tr('工作区工具','Navigation'));
 el.querySelector('[data-help=demo]').lastChild.textContent=tr('用法演示','Quick tour');
 el.querySelector('[data-help=community]').lastChild.textContent=tr('留言合作','Feedback');
 labels.splice(0,labels.length,...tr(['看板事项','进行中','待处理','已完成'],['All cards','In progress','Pending','Done']));
 menu.splice(0,menu.length,...tr(['工作台','找对话','工作历史','Token 管家','设置'],['Board','Find chats','History','Token manager','Settings']));
 if(data.demo){
  const banner=el.querySelector('.sample-bar');
  banner.querySelector('b').textContent=tr('模拟数据','Demo data');
  banner.querySelector('span').textContent=tr('所有对话、模型与用量均为虚构。修改仅在当前页面有效。','All chats, models and usage are fictional. Reload to reset your edits.');
 }
}
function rememberLanguage(){
 if(inline)return;
 // On file: URLs, Chromium only allows rewriting the fragment.
 const url=new URL(location.href);
 if(url.protocol==='file:')url.hash='lang='+language+(lite.available?'&mode='+lite.mode():'');
 else{
  url.searchParams.set('lang',language);
  if(url.hash.startsWith('#lang='))url.hash='mode='+lite.mode();
 }
 try{window.history.replaceState(null,'',url)}catch{}
}
function snapshotDrafts(){
 const restoreIntent=snapshotIntent();
 const fields='input:not([type=file]),textarea:not([readonly]),select';
 const body=ui('body');
 const saved=Array.from(body.querySelectorAll(fields),field=>({
  id:field.name||field.getAttributeNames().find(k=>k.startsWith('data-'))||field.type,
  value:field.value,checked:field.checked,changed:field.value!==field.defaultValue
 }));
 const open=[...body.querySelectorAll('details')].map(d=>d.open);
 return ()=>{
  // Recreate dependent choices before restoring the rest of the form.
  saved.forEach((record,i)=>{
   const field=body.querySelectorAll(fields)[i];
   if(!field||record.id!==(field.name||field.getAttributeNames().find(k=>k.startsWith('data-'))||field.type))return;
   if(field.type==='checkbox'||field.type==='radio'){field.checked=record.checked;return}
   if(!record.changed||field.value===record.value)return;
   if(field.tagName==='SELECT'&&![...field.options].some(o=>o.value===record.value))return;
   field.value=record.value;
   if(field.matches('[data-tp-source],[data-tp-dest],[data-tp-range]'))field.dispatchEvent(new Event('change',{bubbles:true}));
  });
  restoreIntent();
  body.querySelectorAll('details').forEach((d,i)=>{if(i<open.length)d.open=open[i]});
 };
}
async function switchLanguage(picker){
 if(picker.value===language)return;
 const restoreDrafts=lite.active()?()=>{}:snapshotDrafts();
 language=picker.value;
 updateLanguageUI();
 if(data.demo)translateExamples();
 lite.languageChanged();
 notice();
 render();
 restoreDrafts();
 /*LOCAL_ONLY*/
 if(data.live&&!data.demo){
  picker.disabled=true;
  try{
   await request('language',language);
   data.language=language;
  }catch{notice(tr('语言仅对本次打开有效。','Language changed for this session only.'))}
  finally{picker.disabled=false}
  return;
 }
 /*END_LOCAL*/
 rememberLanguage();
}
el.querySelector('[data-language]').addEventListener('change',e=>{
 e.stopPropagation();
 switchLanguage(e.currentTarget);
});
updateLanguageUI();
