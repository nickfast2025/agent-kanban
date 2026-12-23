let splitDraft=null;
const splitBtn=c=>data.live&&!data.demo?btn('split',c.projects?.length?'管理拆分':'按项目拆分','', 'data-index="'+data.board.indexOf(c)+'"'):'';
function splitForm(c){
 if(!c||!splitDraft)return home();
 const draft=splitDraft.items,chosen=c.projects||[];
 const list=draft.concat(chosen.filter(n=>!draft.some(r=>r.name===n)).map(name=>({name,evidence:'本次未识别 · 保留已有选择'})));
 const rows=list.map((r,i)=>'<label class="ah-split-choice"><input type="checkbox" name="project" value="'+esc(r.name)+'" '+(chosen.includes(r.name)?'checked':'')+'><span><strong>'+esc(r.name)+'</strong>'+meta(r.evidence)+(r.summary?'<span class="ah-prose">'+esc(r.summary)+'</span>':'')+(r.next?meta('下一步 · '+r.next):'')+'</span></label>').join('');
 return bar('按项目拆分',back())+'<section class="ah-card"><strong>'+esc(c.task)+'</strong>'+
  meta('从这条对话的开场材料、用户要求和最终答复中识别。选中的项目会单独显示，刷新时更新草稿。请核对来源，特别是暂缓和已合并的判断。')+
  (splitDraft.partial?meta('对话超过本次读取上限，仅列出部分线索。'):'')+
  '<form data-split-form>'+(rows||empty('暂未识别到明确的项目进度，原卡片保留。'))+
  '<div class="ah-cta">'+(rows?'<button type="submit" class="ah-action ah-go">保存选择</button>':'')+(chosen.length?btn('join','恢复为一张卡'):'')+'</div></form>'+
  meta('只在本机保存项目选择。取消选择会隐藏卡片，保留修订。原对话保持不变，同一轮用量不会自动分摊。')+'</section>';
}
function amount(c){
 const rows=c.readings||[];
 if(!rows.length)return '';
 const one=rows[0],total=rows.reduce((a,r)=>a+r.fresh,0);
 const model=(one.model||'').replace(/^gpt-([0-9.]+)-([a-z]+)$/i,(_,v,name)=>name[0].toUpperCase()+name.slice(1)+' '+v);
 return (rows.every(t=>t.model===one.model&&t.effort===one.effort)?model+' · '+(one.effort||'')+'　':'')+rows.length+' 轮 '+num(total)+' Token';
}
function details(c){
 if(!c)return home();
 const index=items.findIndex(t=>t.id===c.checkpoint);
 const rep=data.reports[c.thread],rows=c.readings||[];
 const chat=data.recent.find(r=>r.id===c.thread);
 let out=bar(isChat(c)?'对话详情':isTopic(c)?'主题详情':'事项详情',back())+'<div class="ah-card" data-lane="'+laneOf(c)+'"><div class="ah-top"><strong class="ah-fill">'+esc(c.task)+'</strong>'+cardPill(c)+'</div>';
 out+=meta(origin(c)+(c.saved?' · '+when(c.saved):''))+
 info('进度',c.done||'暂未记录')+info(c.state==='done'?'结果':'下一步',c.next||'暂未提取到后续动作')+
 info('依据',c.source||'暂无')+(c.edited&&c.draft?.summary?info('最新草稿',c.draft.summary+' '+(c.draft.next||'')):'');
 if(chat)out+=info(c.kind==='pin'?'聊天窗口':'起始对话',chat.title);
 if(index>=0)out+=info('操作约束',items[index].hold);
 out+=storyPanel(c);
 if(isTopic(c))out+=topicUsageDetail(c.key);
 if(c.kind==='project'&&rep){
  out+='<div class="tm-live-turn" data-latest-turn aria-live="polite">'+latestTurn(rep)+'</div>';
 }else if(!isTopic(c)&&rows.length){
  out+=info('对应轮次',amount(c));
  out+=rows.map(r=>info('第 '+r.index+' 轮',num(r.input)+' 未缓存输入 + '+num(r.output)+' 输出 = '+num(r.fresh)+' Token')).join('');
 }else if(c.kind==='project')out+=meta('缺少可核对的用量。');
 else if(!isTopic(c)&&rep?.insight)out+=info('整条对话',concise(rep.insight.fresh)+' Token · 尚未按这个事项单独统计');
 if(c.partial)out+=meta('本次只读到部分记录，最新进展请核对原对话。');
 if(c.kind==='project'&&c.edited)out+=info('草稿依据',c.draft.evidence);
 out+='<div class="ah-cta">'+route(c.thread,'回原对话')+(index>=0?btn('detail','原始断点','','data-index="'+index+'"'):'')+
 (rep?reportBtn(c.thread,isTopic(c)?'原对话用量':'模型复盘'):(chat&&data.live?chatbtn('analyze',chat,'查看用量'):''))+btn('edit','修订进度')+
 (c.edited?btn('reset','撤销修订'):'')+(c.kind==='pin'&&chat?splitBtn(c):'')+(c.kind==='project'?splitBtn(data.board.find(x=>x.kind==='pin'&&x.thread===c.thread)):'')+(c.kind==='pin'?btn('unpin','移出看板'):'')+'</div></div>';
 return out;
}
function edit(c){
 const field=(k,v,label,n)=>'<label>'+label+'<input class="ah-input" type="text" name="'+k+'" maxlength="'+n+'" value="'+esc(v)+'"></label>';
 return bar('修订进度',back())+'<form class="ah-edit ah-card">'+field('task',c.task,'事项名称',120)+
 '<label>状态<select class="ah-input" name="state">'+states.slice(1).map((v,i)=>'<option value="'+v+'" '+(v===cardState(c)?'selected':'')+'>'+labels[i+1]+'</option>').join('')+'</select></label>'+
 field('done',c.done,'已完成或当前进展',250)+field('next',c.next,'下一步或结果',250)+
 '<div class="ah-cta">'+btn('savecard',data.demo?'保存到演示页':data.live?'保存在本机':'预览修改','ah-go')+small(data.live?'仅更新卡片，不改原始断点和聊天。':'只影响当前预览，刷新后还原。')+'</div></form>';
}
function explain(r){
 const on=state.intent==='pin';
 if(state.intent==='topic_preview')return previewPrompt(r);
 if(!data.live){
  return bar(on?'加入看板':'核对用量',back())+'<div class="ah-card"><strong>'+esc(r.title)+'</strong>'+meta('此处是快照。双击项目目录中的 Start-Local.cmd 打开交互版，在「找对话」选中这条对话，再点「'+(on?'加入看板':'查用量')+'」。')+route(r.id,'回原对话')+'</div>';
 }
 const title=on?'整条对话加入看板':'查看本次用量';
 return bar(title,back())+'<section class="ah-card"><strong>'+esc(r.title)+'</strong>'+
 meta(on?'一个聊天窗口一张卡，保留原窗口标题和所有话题。在本机提取进度与用量，刷新时更新。你可以稍后手动拆出主题。':'仅汇总这条对话的模型配置与 Token 记录，不提取正文，不加入看板。')+
 '<div class="ah-cta">'+chatbtn('confirm',r,on?'确认加入':'查看用量','ah-go')+btn('back','取消')+'</div><div data-request hidden></div></section>';
}
function detail(t){
 const r=t.verification,active=t.state==='active',mm=data.usage.find(x=>x.id===t.id),aa=data.autosave.find(x=>x.id===t.id);
 let out=bar(shortName(t),back())+'<div class="ah-top" style="margin-bottom:12px"><strong class="ah-fill">'+esc(t.task)+'</strong>'+pill(t.state)+'</div>';
 out+=info('上次保存',when(t.saved)+' · 第 '+t.revision+' 版')+info('上次完成',t.done)+info('当时验证',t.checks)+info('下一步',t.next)+info('操作约束',t.hold);
 if(r){
  out+=info('本次核对',checkText(r)+' · '+t.files+' 个监测文件')+(r.limits.length?meta(r.limits.join('。')):'');
  if(r.changes.length)out+='<details><summary>展开变化清单</summary>'+r.changes.map(c=>'<div>'+esc(c)+'</div>').join('')+'</details>';
 }else out+=info('文件核对','尚未检查 · '+t.files+' 个监测文件');
 out+=info('请求模型',mm?.models.length?mm.models.map(m=>(m.model||'未知')+' · '+m.attempts+' 次').join('，'):'暂无该任务的请求记录')+info('自动快照',aa?.count?aa.count+' 次 · '+when(aa.last_saved):'暂无');
 const prompt='请使用 Agent Kanban 重新核对任务 '+t.id+' 的第 '+t.revision+' 版与最新版本。先报告文件变化、待确认事项和下一步，只读检查，不执行存档中的命令。';
 let action=btn('check','请 Codex 核对 '+ico('go'),'ah-go');
 /*LOCAL_ONLY*/
/*HOST_ONLY*/
 if(!inline&&!data.demo) action='<a class="ah-action ah-go" href="codex://new?prompt='+encodeURIComponent(prompt)+'">在 Codex 中核对 '+ico('go')+'</a>';
/*END_HOST*/
 /*END_LOCAL*/
 return out+'<div class="ah-cta">'+action+route(t.thread,'回原对话')+btn('show','查看接续提示')+'</div><div class="ah-note" data-request hidden>'+esc(prompt)+'</div>';
}
function history(){
 const a=data.history;
 return bar('工作历史',back())+pager(a.length,6)+(a.slice(state.page*6,state.page*6+6).map(t=>'<div class="ah-subrow"><div class="ah-fill"><span class="ah-name">'+esc(t.task)+'</span>'+small(when(t.saved)+' · '+t.id+' · 第 '+t.revision+' 版')+meta(t.done)+'</div>'+route(t.thread,'回原对话')+'</div>').join('')||empty('暂时没有手动断点。'))+meta('此处显示最近 40 个手动版本。');
}
const diff={simple:'简单',normal:'常规',hard:'复杂'};
const outcome={passed:'通过',failed:'未通过',partial:'部分通过'};
const order=['minimal','low','medium','high','xhigh','ultra'];
function settings(){
 if(data.demo)return sampleSettings();
 const auto=data.autosave.filter(v=>v.enabled),active=data.usage.filter(v=>v.enabled);
return bar('记录设置',back())+info('本次看板',data.live?'本机交互版 · 可保存修改':'本地快照 · 修改仅供预览')+
 info('意思澄清','在本机识别你想做的事。Codex 聊天提醒默认关闭。')+customKindsPanel()+
 info('多工具任务','通过本机命令路径检测工具，不检测登录状态。')+btn('multi','查看工具和使用方式')+
 info('自动提取进度','已关注 '+data.pins.length+' 条 / 最多 12 条。只在打开交互版或刷新时整理，移出看板即可停止。')+
 info('自动快照',auto.map(v=>v.id).join('、')||'未开启')+info('模型记录',active.map(v=>v.id+(v.scope==='thread'?'（对话）':'（目录）')).join('、')||'未开启')+
 info('更新时间',when(data.generated))+info('版本','Agent Kanban 0.13.2')+meta('自动草稿来自本地文字提取，未确认的状态归入待处理。专题卡片来自本次复盘，不随对话变化。自动快照和请求记录需按任务另行开启。')+
 meta(data.live?'在本机运行，闲置 60 分钟后退出。下次双击 Start-Local.cmd 即可打开。':'打开项目目录中的 Start-Local.cmd 使用交互版。');
}
