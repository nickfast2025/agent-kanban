// Hints come exclusively from this UI catalog. Never copy card titles, history or form values.
(()=>{
 const hints={
  home:['回到看板，查看对话卡、主题卡和换挡建议。','Show chat cards, topic cards and effort suggestions.'],
  recent:['查找 Codex 窗口，整条加入或提取主题。','Find a Codex window to add as a chat or extract a topic.'],
  history:['查看手动保存的历史版本。','Review manually saved versions.'],
  manager:['查看总用量、模型复盘与逐轮记录。','Explore overall usage, model settings and individual turns.'],
  settings:['查看记录方式、可用工具和本机设置。','Review recording options, available tools and local settings.'],
  filter:['只显示所选状态的卡片。','Show only cards with this status.'],
  all:['一起查看所有对话卡、主题卡和任务。','Show chats, topics and tasks together.'],
  chats:['跟随原有的聊天窗口，一个窗口可以聊多个话题。','Keep all topics from the same chat window together.'],
  subjects:['只看同一件事，可从一个或多个聊天窗口关联讨论。','Follow a single subject across one or more chat windows.'],
  language:['切换界面语言，原始对话保持不变。','Change the interface language. Original chats stay unchanged.'],
  refresh:['重新读取本机记录并更新看板。','Reread local records and update the board.'],
  'sample-reset':['重新加载演示，撤销本页的示例修改。','Reload the demo and discard edits made here.'],
  'sample-chat':['查看虚构对话里的提问和答复。','Read the prompts and replies in this fictional chat.'],
  chat:['在 Codex 中打开原聊天窗口。','Open the original chat in Codex.'],
  card:['查看进展、下一步和换挡依据。','Review progress, next steps and effort evidence.'],
  advice:['查看建议的依据，也可以反馈下次用多少推理强度。','See why this level was suggested and give effort feedback.'],
  back:['返回上一页，未保存的修改将丢弃。','Go back and discard any unsaved changes.'],
  prev:['查看上一页。','Show the previous page.'],
  next:['查看下一页。','Show the next page.'],
  pin:['确认后将整个聊天窗口作为一张卡片加入。','Review and add the entire chat as one card.'],
  confirm:['确认当前操作并查看结果。','Confirm this action and view the result.'],
  analyze:['读取这条对话的模型配置和用量。','Load model settings and usage for this chat.'],
  edit:['修改卡片的标题、进度或状态。','Edit the card title, progress or status.'],
  savecard:['保留卡片修改，原对话不变。','Save changes to the card only.'],
  reset:['撤销卡片修改，恢复自动草稿。','Undo card edits and restore the draft.'],
  split:['选择需要独立追踪的项目。','Choose projects to track on separate cards.'],
  saveSplit:['根据勾选的项目更新看板。','Update the board with the selected projects.'],
  join:['把拆分的项目恢复为一张对话卡。','Return split projects to one chat card.'],
  unpin:['先了解移除的影响，再决定是否继续。','Check what will be removed before confirming.'],
  unpinNow:['移除对话卡和拆出的项目，原聊天保留。','Remove the chat card and split projects. Keep the original chat.'],
  detail:['查看保存时的进度、核对结果和约束。','Review progress, checks and constraints at save time.'],
  show:['查看可以带回 Codex 的只读核对提示。','Show a read-only review prompt for Codex.'],
  check:['打开 Codex 核对已保存的任务版本。','Open Codex to review saved task versions.'],
  topics:['管理同一主题在不同窗口里的讨论。','Manage related turns across chat windows.'],
  'library-source':['返回聊天列表，选择要关联的来源。','Find a chat to use as a source.'],
  'library-preview':['预览这条对话中可加入主题的片段。','Preview turns you can link to a topic.'],
  'topic-list':['返回主题或来源列表。','Go back to topics or sources.'],
  'topic-open':['查看主题脉络、来源和用量。','Review the topic timeline, sources and usage.'],
  'topic-add':['选取一个或多个轮次加入主题。','Select turns to link to a topic.'],
  'topic-accept':['把这段讨论加入当前主题。','Include this discussion in the current topic.'],
  'topic-save':['只关联选中的轮次，保留原聊天。','Link the selected turns and keep the original chat intact.'],
  'topic-cancel':['取消本次关联，现有主题不变。','Cancel this link and keep existing topics unchanged.'],
  high:['建议下次少用一点推理强度，不会切换模型。','Request less effort next time. The model stays unchanged.'],
  ok:['反馈当前推理强度合适。','Mark the current effort level as a good fit.'],
  low:['建议下次多用一点推理强度，不会切换模型。','Request more effort next time. The model stays unchanged.'],
  clear:['撤销这张卡的反馈，恢复自动建议。','Clear this feedback and restore the automatic suggestion.'],
  source:['查看这一步对应的原始提问和答复。','Read the prompts and replies behind this step.'],
  editStep:['微调这一步的阶段和摘要，保留原文。','Edit the stage and summary without changing the source.'],
  saveStep:['保存此处的阶段和摘要。','Save this stage and summary.'],
  resetStep:['撤销微调并恢复原来的摘要。','Undo edits and restore the original summary.'],
  models:['按总量、对话或主题复盘用量。','Explore usage across all chats or by chat or topic.'],
  tokens:['按轮次检查推理强度、依据和结果。','Inspect effort, evidence and outcomes for each turn.'],
  overview:['按时间段核对本机工具的用量。','Review local tool usage over a selected period.'],
  preferences:['输入简短要求，先核对看板理解的意思。','Type a short request and check how the board understood it.'],
  multi:['查看其他工具的支持方式和用量记录。','Check supported tools and usage records.'],
  total:['每条对话只计一次，主题用量不会重复累加。','Count each chat once, without adding topic usage again.'],
  byChat:['查看每个聊天窗口的独立用量。','See the usage of each chat window.'],
  byTopic:['只统计主题关联的轮次，不同主题的用量可能重叠。','Count linked turns only. Topics can overlap.'],
  report:['查看该对话的模型、推理强度和用量。','Review the model, effort level and usage for this chat.'],
  'review-topic':['打开主题的脉络与用量明细。','Open the topic timeline and usage details.'],
  'review-refresh':['刷新最近对话的用量数据。','Refresh usage for recent chats.'],
  'sync-turns':['重新读取原对话的最新轮次。','Load the latest turns from the original chat.'],
  period:['按此时间范围查看用量。','Show usage for this time range.'],
  watch:['重新读取当前时段的用量。','Refresh usage for the current period.'],
  'hc-days':['只看这个时段内完成的轮次。','Show turns completed during this period.'],
  'hc-more':['继续显示更早的轮次。','Show earlier completed turns.'],
  'hc-expand':['展开或收起本轮用量明细和评价。','Toggle usage details and feedback for this turn.'],
  'hc-vote':['记录这轮的完成情况，再点一次撤销。','Record this outcome. Select it again to clear it.'],
  'hc-cause':['标记返工或未解决的主要原因。','Record the main reason for rework or an unresolved result.'],
  'intent-example':['用示例体验意图识别。','Try intent detection with an example.'],
  'intent-accept':['确认当前要求，准备复制。','Confirm the request and prepare it for copying.'],
  'intent-pick':['按此任务类型理解要求。','Use this task type to interpret the request.'],
  'intent-adjust':['补充或修改要求。','Add details or revise the request.'],
  'intent-ignore':['取消本次确认。','Dismiss this interpretation.'],
  'intent-reset':['清空当前输入。','Clear the current input.'],
  'intent-again':['重新识别当前输入。','Interpret the request again.'],
  'intent-copy':['复制要求，不会自动发送。','Copy the request without sending it.'],
  'intent-open':['将已确认的要求带到多工具。','Bring the confirmed request into Tools.'],
  'pref-remove':['移除这个自定义任务类型。','Remove this custom task type.'],
  addKind:['保存新的自定义任务类型。','Save a new custom task type.'],
  'mt-source':['选择工具并查看接入方式。','Select the tool to see how it connects.'],
  'mt-sync':['读取工具在本机保存的执行结果。','Read results saved locally by the tools.'],
  'mt-open':['查看工具任务、执行情况和结果。','Open this tool task and review its status and results.'],
  'mt-read':['读取所选对话的用量。','Read usage for the selected chat.'],
  'mt-record':['在本机记录任务。','Record the task locally.'],
  'mt-attach':['将所选轮次关联到这项任务。','Link the selected turns to the task.'],
  'mt-command':['复制终端命令，不会执行。','Copy the command without running it.'],
  'mt-copy':['复制指令，稍后自行粘贴。','Copy the prompt to paste manually.'],
  'mt-done':['标记为已执行，仅评价结果。','Mark the task as completed and rate the result.'],
  'mt-delete':['移除这条本机任务记录。','Remove this local task record.'],
  'mt-vote':['记录对此次任务结果的评价。','Rate this task result.'],
  'mt-file':['选择本机工具导出的用量文件。','Choose a usage export from a local tool.'],
  'mt-import':['将已核对的用量关联到任务。','Link the reviewed usage to this task.'],
  'mt-list':['返回多工具任务列表。','Return to the tool task list.'],
  'mt-repeat':['复用任务要求创建新记录。','Reuse the task details for a new record.'],
  'mt-cancel':['取消本次操作。','Cancel this action.'],
  choosefile:['选择要导入的用量文件。','Select a usage file to import.'],
  importfile:['将核对过的用量保存在本机。','Save the reviewed usage locally.'],
  deleteimport:['移除本机的导入记录。','Remove this imported record.'],
  cancelimport:['取消导入。','Cancel this import.'],
  demo:['用虚构示例了解聊天脉络和换挡建议。','Try timelines and effort feedback with fictional data.'],
  community:['起草反馈、提交需求或参与工具接入。','Draft feedback, request a feature or help with integrations.'],
  kind:['选择相应的留言模板。','Choose a feedback template.'],
  copy:['只复制留言，稍后自行提交。','Copy the draft to submit manually.'],
  vote:['试试反馈怎样改变建议，不影响看板。','Try feedback without changing your board.'],
  demoReset:['重置演示中的模拟评价。','Reset the example rating.'],
  tour:['重新演示看板的主要功能。','Replay the guided tour.'],
  github:['前往 GitHub 项目页面，不会自动提交。','Open the project on GitHub. Nothing is submitted automatically.'],
  close:['关闭当前窗口。','Close this dialog.'],
  details:['展开或收起详细信息。','Show or hide details.']
 };
 const aliases={'review-chat':'report','review-next':'next','review-prev':'prev','mt-dscopy':'mt-command'};
 const controls='button,a[href],summary,[data-language]';
 function key(b){
  const d=b.dataset;
  if(d.help)return d.help==='reset'?'demoReset':d.help;
  if(d.story)return d.story==='edit'?'editStep':'source';
  if('storyAdvice' in d||b.querySelector('.story-hint'))return 'advice';
  if('watch' in d)return d.watch==='sync'?'watch':'period';
  if('language' in d)return 'language';
  if('dismiss' in d)return 'close';
  if('replayTour' in d)return 'tour';
  if('save' in d)return 'saveStep';
  if('reset' in d)return 'resetStep';
  if(b.matches('summary'))return 'details';
  if(b.matches('a'))return b.matches('.ah-guide a')?'github':b.matches('.ah-go')?'check':'chat';
  if(b.type==='submit')return b.closest('[data-new-kind]')?'addKind':'saveSplit';
  if(d.op==='filter'&&d.index==='0')return 'all';
  if(d.op==='hub')return ['models','tokens','overview','preferences','multi'][d.index];
  if(d.op==='library-lane')return {all:'all',chat:'chats',topic:'subjects'}[d.value];
  if(d.op==='review-tab')return {total:'total',chat:'byChat',topic:'byTopic'}[d.value];
  if(d.op==='topic-feel')return d.value;
  if(d.op==='confirm')return {topic_preview:'library-preview',pin:'pin',analyze:'analyze'}[state.intent];
  return aliases[d.op]||d.op;
 }
 function mark(b){
  const words=hints[key(b)];
  if(!Array.isArray(words))return;
  const text=tr(...words);
  if(b.title!==text)b.title=text;
  return text;
 }
 const scan=node=>{
  if(node.nodeType!==1)return;
  if(node.matches(controls))mark(node);
  node.querySelectorAll(controls).forEach(mark);
  node.querySelectorAll('span.story-hint[title]').forEach(s=>s.removeAttribute('title'));
 };
 // Native hover titles and a visible, keyboard-only hint. Keep the hint in the active dialog.
 let tooltip;
 function hide(){tooltip?.remove();tooltip=null}
 el.addEventListener('focusin',e=>{
  hide();
  const b=e.target.closest(controls);
  if(!b||!b.matches(':focus-visible'))return;
  const text=mark(b);
  if(!text)return;
  tooltip=document.createElement('div');
  tooltip.setAttribute('role','tooltip');
  tooltip.textContent=text;
  tooltip.style.cssText='position:fixed;z-index:9999;pointer-events:none;max-width:min(22rem,calc(100vw - 24px));box-sizing:border-box;padding:7px 10px;font:13px/1.5 system-ui;color:#fff;background:#264743;border-radius:7px;box-shadow:0 2px 8px #0002';
  (b.closest('dialog')||el).appendChild(tooltip);
  const r=b.getBoundingClientRect(),w=tooltip.offsetWidth,h=tooltip.offsetHeight;
  tooltip.style.left=Math.max(8,Math.min(r.left,innerWidth-w-10))+'px';
  tooltip.style.top=Math.max(8,r.bottom+h+10<innerHeight?r.bottom+6:r.top-h-6)+'px';
 });
 el.addEventListener('focusout',hide);
 el.addEventListener('pointerdown',hide);
 el.addEventListener('keydown',e=>{if(e.key==='Escape')hide()});
 window.addEventListener('scroll',hide,true);
 window.addEventListener('resize',hide);
 new MutationObserver(records=>{
  if(records.some(r=>r.attributeName==='lang')){hide();scan(el);return}
  if(tooltip&&!el.contains(document.activeElement))hide();
  for(const r of records){
   if(r.type==='attributes')mark(r.target);
   else r.addedNodes.forEach(scan);
  }
 }).observe(el,{childList:true,subtree:true,attributes:true,attributeFilter:['lang','data-op']});
 scan(el);
})();
