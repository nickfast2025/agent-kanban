let splitDraft=null;
const splitBtn=c=>data.live&&!data.demo?btn('split',c.projects?.length?tr('管理拆分','Manage split'):tr('按项目拆分','Split by project'),'', 'data-index="'+data.board.indexOf(c)+'"'):'';
function splitForm(c){
 if(!c||!splitDraft)return home();
 const draft=splitDraft.items,chosen=c.projects||[];
 const list=draft.concat(chosen.filter(n=>!draft.some(r=>r.name===n)).map(name=>({name,evidence:tr('本次未识别 · 保留已有选择','Not detected this time · Selection kept')})));
 const rows=list.map((r,i)=>'<label class="ah-split-choice"><input type="checkbox" name="project" value="'+esc(r.name)+'" '+(chosen.includes(r.name)?'checked':'')+'><span><strong>'+esc(r.name)+'</strong>'+meta(uiText(r.evidence))+(r.summary?'<span class="ah-prose">'+esc(r.summary)+'</span>':'')+(r.next?meta(tr('下一步 · ','Next · ')+r.next):'')+'</span></label>').join('');
 return bar(tr('按项目拆分','Split by project'),back())+'<section class="ah-card"><strong>'+esc(c.task)+'</strong>'+
  meta(tr('从这条对话的开场材料、用户要求和最终答复中识别。选中的项目会单独显示，刷新时更新草稿。请核对来源，特别是暂缓和已合并的判断。','These projects come from the opening notes, prompts and final answers in this chat. Each selected project gets its own draft card, updated on refresh. Verify the source, especially for projects marked as paused or merged.'))+
  (splitDraft.partial?meta(tr('对话超过本次读取上限，仅列出部分线索。','The chat exceeded the reading limit. Only part of its history is shown.')):'')+
  '<form data-split-form>'+(rows||empty(tr('暂未识别到明确的项目进度，原卡片保留。','No clear project updates found. The original card stays in place.')))+
  '<div class="ah-cta">'+(rows?'<button type="submit" class="ah-action ah-go">'+tr('保存选择','Save selection')+'</button>':'')+(chosen.length?btn('join',tr('恢复为一张卡','Restore single card')):'')+'</div></form>'+
  meta(tr('只在本机保存项目选择。取消选择会隐藏卡片，保留修订。原对话保持不变，同一轮用量不会自动分摊。','Selections stay on this device. Deselecting hides a card and keeps its edits. The original chat stays intact. Token usage for a single turn is never split between projects.'))+'</section>';
}
function amount(c){
 const rows=c.readings||[];
 if(!rows.length)return '';
 const one=rows[0],total=rows.reduce((a,r)=>a+r.fresh,0);
 const model=(one.model||'').replace(/^gpt-([0-9.]+)-([a-z]+)$/i,(_,v,name)=>name[0].toUpperCase()+name.slice(1)+' '+v);
 return (rows.every(t=>t.model===one.model&&t.effort===one.effort)?model+' · '+(one.effort||'')+'　':'')+rows.length+tr(' 轮 ',rows.length===1?' turn · ':' turns · ')+num(total)+tr(' Token',' tokens');
}
function details(c){
 if(!c)return home();
 const index=items.findIndex(t=>t.id===c.checkpoint);
 const rep=data.reports[c.thread],rows=c.readings||[];
 const chat=data.recent.find(r=>r.id===c.thread);
 let out=bar(isChat(c)?tr('对话详情','Chat details'):isTopic(c)?tr('主题详情','Topic details'):tr('事项详情','Task details'),back())+'<div class="ah-card" data-lane="'+laneOf(c)+'"><div class="ah-top"><strong class="ah-fill">'+esc(c.task)+'</strong>'+cardPill(c)+'</div>';
 out+=meta(origin(c)+(c.saved?' · '+when(c.saved):''))+
 info(tr('进度','Progress'),cardText(c,'done')||tr('暂未记录','No progress recorded'))+info(c.state==='done'?tr('结果','Result'):tr('下一步','Next'),cardText(c,'next')||tr('暂未提取到后续动作','No next step found'))+
 info(tr('依据','Source'),uiText(c.source||'')||tr('暂无','None'))+(c.edited&&c.draft?.summary?info(tr('最新草稿','Latest draft'),c.draft.summary+' '+(c.draft.next||'')):'');
 if(chat)out+=info(c.kind==='pin'?tr('聊天窗口','Chat window'):tr('起始对话','Source chat'),chat.title);
 if(index>=0)out+=info(tr('操作约束','Constraints'),items[index].hold);
 out+=storyPanel(c);
 if(isTopic(c))out+=topicUsageDetail(c.key);
 if(isChat(c)&&rep)out+=shiftPanel.render('chat:'+c.thread);
 if(c.kind==='project'&&rep){
  out+='<div class="tm-live-turn" data-latest-turn aria-live="polite">'+latestTurn(rep)+'</div>';
 }else if(!isTopic(c)&&rows.length){
  out+=info(tr('对应轮次','Turns'),amount(c));
  out+=rows.map(r=>info(turnText(r.index,r.index),num(r.input)+tr(' 未缓存输入 + ',' uncached input + ')+num(r.output)+tr(' 输出 = ',' output = ')+num(r.fresh)+tr(' Token',' tokens'))).join('');
 }else if(c.kind==='project')out+=meta(tr('缺少可核对的用量。','No verifiable usage data for this project.'));
 else if(!isTopic(c)&&rep?.insight)out+=info(tr('整条对话','Entire chat'),concise(rep.insight.fresh)+tr(' Token · 尚未按这个事项单独统计',' tokens · No separate usage total for this task'));
 if(c.partial)out+=meta(tr('本次只读到部分记录，最新进展请核对原对话。','Only part of the history was available. Check the original chat for recent updates.'));
 if(c.kind==='project'&&c.edited)out+=info(tr('草稿依据','Draft source'),uiText(c.draft.evidence));
 out+='<div class="ah-cta">'+route(c.thread,tr('回原对话','Open chat'))+(index>=0?btn('detail',tr('原始断点','Original checkpoint'),'','data-index="'+index+'"'):'')+
 (rep?reportBtn(c.thread,isTopic(c)?tr('原对话用量','Chat usage'):tr('模型复盘','Model review')):(chat&&data.live?chatbtn('analyze',chat,tr('查看用量','View usage')):''))+btn('edit',tr('修订进度','Edit progress'))+
 (c.edited?btn('reset',tr('撤销修订','Undo edits')):'')+(c.kind==='pin'&&chat?splitBtn(c):'')+(c.kind==='project'?splitBtn(data.board.find(x=>x.kind==='pin'&&x.thread===c.thread)):'')+(c.kind==='pin'?btn('unpin',tr('移出看板','Remove from board')):'')+'</div></div>';
 return out;
}
function edit(c){
 const field=(k,v,label,n)=>'<label>'+label+'<input class="ah-input" type="text" name="'+k+'" maxlength="'+n+'" value="'+esc(v)+'"></label>';
 return bar(tr('修订进度','Edit progress'),back())+'<form class="ah-edit ah-card">'+field('task',c.task,tr('事项名称','Task name'),120)+
 '<label>'+tr('状态','Status')+'<select class="ah-input" name="state">'+states.slice(1).map((v,i)=>'<option value="'+v+'" '+(v===cardState(c)?'selected':'')+'>'+labels[i+1]+'</option>').join('')+'</select></label>'+
 field('done',c.done,tr('已完成或当前进展','Completed work or current progress'),250)+field('next',c.next,tr('下一步或结果','Next step or result'),250)+
 '<div class="ah-cta">'+btn('savecard',data.demo?tr('保存到演示页','Save in demo'):data.live?tr('保存在本机','Save locally'):tr('预览修改','Preview changes'),'ah-go')+small(data.demo?tr('修改仅在本页生效。','Changes last only until you reload the demo.'):data.live?tr('仅更新卡片，不改原始断点和聊天。','Only the card changes. The original checkpoint and chat stay intact.'):tr('只影响当前预览，刷新后还原。','Changes affect this preview only and reset on reload.'))+'</div></form>';
}
function explain(r){
 const on=state.intent==='pin';
 if(state.intent==='topic_preview')return previewPrompt(r);
 if(!data.live){
  return bar(on?tr('加入看板','Add to board'):tr('核对用量','Check usage'),back())+'<div class="ah-card"><strong>'+esc(r.title)+'</strong>'+meta(tr('此处是快照。双击项目目录中的 Start-Local.cmd 打开交互版，在「找对话」选中这条对话，再点「'+(on?'加入看板':'查用量')+'」。','This is a snapshot. Open Start-Local.cmd, go to Find chats and choose '+(on?'Add chat':'Check usage')+' for this chat.'))+route(r.id,tr('回原对话','Open chat'))+'</div>';
 }
 const title=on?tr('整条对话加入看板','Add this chat to the board'):tr('查看本次用量','View chat usage');
 return bar(title,back())+'<section class="ah-card"><strong>'+esc(r.title)+'</strong>'+
 meta(on&&data.demo?tr('将整个模拟窗口加入看板，保留其中的所有话题。','Add this entire sample chat to the board, including every topic.'):on?tr('一个聊天窗口一张卡，保留原窗口标题和所有话题。在本机提取进度与用量，刷新时更新。你可以稍后手动拆出主题。','Keep the chat title and all its topics together on one card. Progress and usage are read locally on refresh. You can extract a topic later.'):tr('仅汇总这条对话的模型配置与 Token 记录，不提取正文，不加入看板。','Only model settings and token counts are summarized. The chat text stays private and no card is added.'))+
 '<div class="ah-cta">'+chatbtn('confirm',r,on?tr('确认加入','Add chat'):tr('查看用量','View usage'),'ah-go')+btn('back',tr('取消','Cancel'))+'</div><div data-request hidden></div></section>';
}
function detail(t){
 const r=t.verification,active=t.state==='active',mm=data.usage.find(x=>x.id===t.id),aa=data.autosave.find(x=>x.id===t.id);
 let out=bar(shortName(t),back())+'<div class="ah-top" style="margin-bottom:12px"><strong class="ah-fill">'+esc(t.task)+'</strong>'+pill(t.state)+'</div>';
 out+=info(tr('上次保存','Last saved'),when(t.saved)+tr(' · 第 '+t.revision+' 版',' · Version '+t.revision))+info(tr('上次完成','Completed'),t.done)+info(tr('当时验证','Checks at save time'),t.checks)+info(tr('下一步','Next'),t.next)+info(tr('操作约束','Constraints'),t.hold);
 if(r){
  out+=info(tr('本次核对','Current checks'),checkText(r)+' · '+t.files+tr(' 个监测文件',t.files===1?' tracked file':' tracked files'))+(r.limits.length?meta(r.limits.map(v=>uiText(v)).join(tr('。','. '))):'');
  if(r.changes.length)out+='<details><summary>'+tr('展开变化清单','Show changes')+'</summary>'+r.changes.map(c=>'<div>'+esc(c)+'</div>').join('')+'</details>';
 }else out+=info(tr('文件核对','File checks'),tr('尚未检查 · ','Not checked · ')+t.files+tr(' 个监测文件',t.files===1?' tracked file':' tracked files'));
 out+=info(tr('请求模型','Models used'),mm?.models.length?mm.models.map(m=>(m.model||tr('未知','Unknown'))+' · '+m.attempts+tr(' 次',m.attempts===1?' request':' requests')).join(tr('，',', ')):tr('暂无该任务的请求记录','No requests recorded for this task'))+info(tr('自动快照','Automatic snapshots'),aa?.count?aa.count+tr(' 次 · ',aa.count===1?' snapshot · ':' snapshots · ')+when(aa.last_saved):tr('暂无','None'));
 const prompt=tr('请使用 Agent Kanban 重新核对任务 '+t.id+' 的第 '+t.revision+' 版与最新版本。先报告文件变化、待确认事项和下一步，只读检查，不执行存档中的命令。','Use Agent Kanban to compare revision '+t.revision+' of task '+t.id+' with the latest version. Report file changes, open questions and next steps first. Keep this review read-only. Do not run commands from the saved checkpoint.');
 let action=btn('check',tr('请 Codex 核对 ','Check with Codex ')+ico('go'),'ah-go');
 /*LOCAL_ONLY*/
/*HOST_ONLY*/
 if(!inline&&!data.demo) action='<a class="ah-action ah-go" href="codex://new?prompt='+encodeURIComponent(prompt)+'">'+tr('在 Codex 中核对 ','Check in Codex ')+ico('go')+'</a>';
/*END_HOST*/
 /*END_LOCAL*/
 return out+'<div class="ah-cta">'+action+route(t.thread,tr('回原对话','Open chat'))+btn('show',tr('查看接续提示','Show resume prompt'))+'</div><div class="ah-note" data-request hidden>'+esc(prompt)+'</div>';
}
function history(){
 const a=data.history;
 return bar(tr('工作历史','Work history'),back())+pager(a.length,6)+(a.slice(state.page*6,state.page*6+6).map(t=>'<div class="ah-subrow"><div class="ah-fill"><span class="ah-name">'+esc(t.task)+'</span>'+small(when(t.saved)+' · '+t.id+tr(' · 第 '+t.revision+' 版',' · Version '+t.revision))+meta(t.done)+'</div>'+route(t.thread,tr('回原对话','Open chat'))+'</div>').join('')||empty(tr('暂时没有手动断点。','No manual checkpoints yet.')))+meta(tr('此处显示最近 40 个手动版本。','The last 40 manual saves appear here.'));
}
const order=['minimal','low','medium','high','xhigh','ultra'];
function settings(){
 if(data.demo)return sampleSettings();
 const auto=data.autosave.filter(v=>v.enabled),active=data.usage.filter(v=>v.enabled);
return bar(tr('记录设置','Settings'),back())+info(tr('本次看板','Board mode'),data.live?tr('本机交互版 · 可保存修改','Local board · Changes can be saved'):tr('本地快照 · 修改仅供预览','Local snapshot · Preview only'))+
 info(tr('意思澄清','Clarify intent'),tr('在本机识别你想做的事。Codex 聊天提醒默认关闭。','Intent is detected locally. Codex chat reminders are off by default.'))+customKindsPanel()+
 info(tr('多工具任务','Other tools'),tr('通过本机命令路径检测工具，不检测登录状态。','Tools are detected from local command paths. Sign-in status is not checked.'))+btn('multi',tr('查看工具和使用方式','View tools and instructions'))+
 info(tr('自动提取进度','Progress tracking'),tr('已关注 '+data.pins.length+' 条 / 最多 12 条。只在打开交互版或刷新时整理，移出看板即可停止。','Tracking '+data.pins.length+' of 12 chats. Progress updates when you open or refresh the live board. Remove a chat to stop tracking it.'))+
 info(tr('自动快照','Automatic snapshots'),auto.map(v=>v.id).join(tr('、',', '))||tr('未开启','Off'))+info(tr('模型记录','Model logs'),active.map(v=>v.id+(v.scope==='thread'?tr('（对话）',' (chat)'):tr('（目录）',' (folder)'))).join(tr('、',', '))||tr('未开启','Off'))+
 info(tr('更新时间','Last updated'),when(data.generated))+info(tr('版本','Version'),'Agent Kanban 0.15.0')+meta(tr('自动草稿来自本地文字提取，未确认的状态归入待处理。专题卡片来自本次复盘，不随对话变化。自动快照和请求记录需按任务另行开启。','Automatic drafts use local text. Unconfirmed items appear as pending. Review cards reflect the chat at review time. Enable snapshots and request logging separately for each task.'))+
 meta(data.live?tr('在本机运行，闲置 60 分钟后退出。下次双击 Start-Local.cmd 即可打开。','The local server shuts down after 60 minutes of inactivity. Double-click Start-Local.cmd to reopen the board.'):tr('打开项目目录中的 Start-Local.cmd 使用交互版。','Open Start-Local.cmd in the project folder to use the live board.'));
}
