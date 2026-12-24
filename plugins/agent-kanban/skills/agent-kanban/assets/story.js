// Compare only a topic's own configuration, never the latest turn of its parent conversation.
const storyDirection=state=>({up:tr('↑ 升档','↑ Raise'),down:tr('↓ 降档','↓ Lower'),keep:tr('→ 平档','→ Keep'),hold:tr('→ 平档','→ Keep'),start:tr('起步建议','Starting point'),wait:tr('暂不判档','No suggestion')})[state];
const storyEfforts=['low','medium','high','xhigh','ultra'];
function automaticAdvice(c){
 const group=(data.topics||[]).find(x=>x.key===c.key);
 const prior=c.draft||{},rep=data.reports?.[c.thread];
 const verdict=(state,title,why)=>({state,direction:storyDirection(state),title,why});
 const hold=reason=>({...verdict('hold',reason+tr('，暂不调整',' · No change'),tr('目前没有新的执行任务。恢复后，再根据下一步工作选择档位。','Nothing is pending right now. Choose an effort level for the next step when work resumes.')),paused:true});
 if(prior.hold&&!c.edited)return hold(tr('任务暂缓','Task paused'));
 const action=c.next||'';
 if(/暂不联系|等.*维护者|等待回复/.test(action))return hold(tr('等待回复','Waiting for a reply'));
 const levels=group?.week||[];
 const mismatch=(label,why)=>({...verdict('wait',label,why),mismatch:true});
 const trial=levels.find(g=>g.trials?.length);
 if(trial){
  const a=trial.trials[0];
  return mismatch(tr('先核对模型 · ','Check model · ')+modelTitle(trial.model),tr(a.label+' 有 '+a.n+' 轮的请求标签与配置不同。先核对来源，无法据此确认自动路由。',uiText(a.label)+' · Request labels differ from the configured model in '+a.n+' turns. Check the source before assuming an automatic switch.'));
 }
 const sourceIndex=c.kind==='project'?prior.index:data.chatFeedback?.[c.key]?.index;
 const anchor=sourceIndex>0?rep?.timeline?.find(t=>t.index===sourceIndex&&t.status==='completed'):null;
 const check=anchor&&(data.checkup?.[c.thread]||[]).find(t=>t.index===sourceIndex);
 const label=rep?.activities?.[sourceIndex];
 const turns=c.topicTurns||c.turns||[];
 const rows=c.kind==='topic'?(rep?.timeline||[]).filter(x=>turns.includes(x.index)&&x.status==='completed'):[];
 const mismatched=t=>Object.keys(t.usage_models||{}).some(m=>m!==t.model);
 if(levels.some(g=>g.different)||rows.some(mismatched)||(anchor&&mismatched(anchor)))
  return mismatch(tr('先核对模型','Check model'),tr('部分请求的模型标签与配置不同，不能据此判断实际路由。','Some request labels differ from the configured model. The actual route is unknown.'));
 const valid=row=>row?.model&&!['auto','mixed','unknown','default'].includes(row.model)&&storyEfforts.includes(row.effort);
 const shift=(row,target,why,scope='')=>{
  if(!valid(row)||!storyEfforts.includes(target))return verdict('wait',tr('档位记录不全','Incomplete effort records'),why);
  const from=row.effort,delta=storyEfforts.indexOf(target)-storyEfforts.indexOf(from);
  const direction=delta>0?'up':delta<0?'down':'keep';
  const change=delta?from+' → '+target:tr('保持 ','')+from;
  return verdict(direction,change+' · '+(scope||modelTitle(row.model)),why);
 };
 if(c.kind==='pin'){
  if(!valid(anchor))return verdict('wait',tr('缺少档位记录','No effort record'),tr('暂时无法确认本窗口最近完成的一轮所用的档位。','The effort level of the last completed turn in this chat is unknown.'));
  const why=tr('依据本窗口第 '+sourceIndex+' 轮'+(label?'「'+label+'」':'')+'。','Based on turn '+sourceIndex+' in this chat'+(label?' ('+uiText(label)+')':'')+'. ');
  if(check&&['up','down','keep'].includes(check.status))
   return shift(anchor,check.status==='keep'?anchor.effort:check.target,why+uiText(check.reason||'')+tr(' 仅供下次处理相似任务时参考。',' Use this as a guide for similar work.'));
  return verdict('hold',tr('先保持 ','Keep ')+anchor.effort,why+tr('证据有限，暂时沿用这个档位。','Keep this setting until there is more evidence.'));
 }
 const choices=levels.flatMap(g=>g.findings.map(f=>({g,f})));
 const focus=choices.filter(({g,f})=>!sourceIndex||label===f.label&&anchor?.model===g.model&&anchor?.effort===g.effort);
 if(focus.length===1){
  const {g,f}=focus[0];
  if(f.status==='up'||f.status==='keep'){
   return shift(g,f.status==='keep'?g.effort:f.target,
    tr('近 7 天，这个话题的「'+f.label+'」有 '+f.n+' 轮给出相同信号。',uiText(f.label)+' · '+f.n+' turns on this topic showed the same pattern over the last 7 days. ')+(f.status==='up'?tr('返工原因标为判断或实现偏差。','You attributed rework to a reasoning or implementation error.'):tr('下次同类任务先沿用。','Keep this setting for similar tasks.')));
  }
  if(f.status==='down'&&f.peer>=3){
   return shift(g,f.target,tr('近 7 天「'+f.label+'」有 '+f.n+' 轮提示可降档，目标档另有 '+f.peer+' 轮提示可保持。请复核任务难度和结果。',uiText(f.label)+' · Over the last 7 days, '+f.n+' turns suggested lowering effort. Another '+f.peer+' turns at the lower level suggested keeping it. Check the difficulty and outcomes.'));
  }
 }
 if(check&&['up','keep'].includes(check.status)){
  return shift(anchor,check.status==='keep'?anchor.effort:check.target,
   tr('按进度依据第 '+anchor.index+' 轮'+(label?'「'+label+'」':'')+'判断。','Based on the progress recorded in turn '+anchor.index+(label?' ('+uiText(label)+')':'')+'. ')+uiText(check.reason||'')+tr(' 仅供下次同类任务参考。',' Use this as a guide for similar work.'));
 }
 const one=rows[0];
 const uniform=valid(one)&&rows.length===turns.length&&rows.every(t=>t.model===one.model&&t.effort===one.effort);
 if(/真实.*(?:验证|续写|跨卡|测试)|验证真实|跨卡测试|实验复现/.test(action)){
  const basis=uniform?one:valid(anchor)?anchor:null;
  if(basis&&check&&check.status!=='unknown')return shift(basis,'high',tr('上次配置为 '+modelTitle(basis.model)+' · '+basis.effort+'。仅按下一步实验建议试用 high，尚无同类验收结果。','Last used '+modelTitle(basis.model)+' · '+basis.effort+'. Try high for the next experiment only. Comparable results have yet to be verified.'),tr('仅限实验验证','Experiment only'));
  if(basis)return verdict('wait',tr('先核对实验条件','Check the test conditions'),uiText(check?.reason||'')||tr('尚无足够的同类结果。','There are too few comparable results.'));
  return verdict('start',tr('high · 实验验证','high · Experiment'),tr('没有单一可核对的原档位，无法判断升降。下一步实验验证可先试 high。','There is no single previous setting to compare. Try high for the next experiment.'));
 }
 if(uniform){
  const name=modelTitle(one.model)+' · '+one.effort;
  if(/(?:查看|调整|打开).*(?:设置|偏好|用量)/.test(action)&&['ultra','xhigh','high'].includes(one.effort))
   return shift(one,'medium',tr('历史配置为 '+name+'。仅在下一步查看设置或用量时试用 medium，不能据此判断此前开发时的档位偏高。','Previous setting · '+name+'. Try medium only for checking settings or usage. Earlier development work may still require more effort.'),tr('仅查设置或用量','Settings or usage checks only'));
  return verdict('hold',tr('先保持 ','Keep ')+one.effort+tr(' · 证据有限',' · Limited evidence'),tr('已关联 '+rows.length+' 轮使用 '+name+'。缺少同类结果，先沿用，无法判断是否浪费。',name+' was used in '+rows.length+(rows.length===1?' linked turn.':' linked turns.')+' Keep it until comparable outcomes are available.'));
 }
 // Only a consistent, explicitly linked topic can use its own completed outcomes.
 if(group?.feedback&&group.parts?.length){
  const found=group.parts.flatMap(p=>p.indexes.map(i=>data.checkup?.[p.thread]?.find(r=>r.index===i)));
  const wrong=found.find(r=>r?.status==='up'&&r.cause==='reasoning');
  if(wrong)return shift(group.feedback,wrong.target,tr('这个主题有返工记录，你标记了判断或实现偏差。先试高一档，再核对结果。','You marked a reasoning or implementation error that led to rework on this topic. Try one level higher and check the result.'));
  const passed=found.filter(r=>r?.outcome==='first'&&r.status==='keep');
  if(!group.feedback.caution&&passed.length>=2)
   return shift(group.feedback,group.feedback.effort,tr('已关联的轮次中，有 '+passed.length+' 轮确认一次搞定，先保持当前档位。','You confirmed first-pass success on '+passed.length+' linked turns. Keep the current effort level.'));
 }
 return verdict('wait',tr('证据不足','Not enough evidence'),uiText(check?.reason||'')||tr('这个话题暂时缺少可核对的同类记录。可在「按主题」里关联片段。','This topic needs more comparable records. Link related turns in Topics.'));
}
function feedbackCard(key){
 const chat=data.chatFeedback?.[key];
 return chat?{key,feedback:chat}:(data.topics||[]).find(x=>x.key===key);
}
function storyAdvice(c){
 const automatic=automaticAdvice(c);
 const feedback=feedbackCard(c.key)?.feedback;
 return calibrateAdvice(automatic,feedback);
}
function calibrateAdvice(automatic,feedback){
 const vote=feedback?.vote;
 const rank=storyEfforts.indexOf(feedback?.effort);
 if(!['high','ok','low'].includes(vote)||rank<0||automatic.paused||automatic.mismatch)return automatic;
 const {model,effort}=feedback;
 const opinion={high:tr('再省一点','Use less'),ok:tr('刚刚好','Just right'),low:tr('多用一点','Use more')}[vote];
 const reason=tr('因为您上次选择了「'+opinion+'」，'+(feedback.index?'本窗口遇到相似任务时，':'下次处理这个主题时，'),'You last chose “'+opinion+'”. '+(feedback.index?'For similar work in this chat, ':'Next time on this topic, '));
 const delta={high:-1,ok:0,low:1}[vote];
 const target=storyEfforts[rank+delta];
 const fromFeedback=(state,title,why)=>({state,direction:storyDirection(state),title,why,opinion});
 // An unresolved problem or a verified need for more reasoning takes precedence over a downshift.
 if(automatic.state==='up'&&delta<=0)
  return fromFeedback('up',automatic.title,tr('你反馈 '+effort+' '+opinion+'，但本话题有判断或实现偏差，优先处理返工。','You chose “'+opinion+'” for '+effort+'. Address the reasoning or implementation error first. ')+automatic.why);
 if(feedback.caution&&delta<0)
  return fromFeedback('hold',tr('先保持 ','Keep ')+effort,tr('你反馈 '+effort+' 偏高。当前有风险、阻碍或未完成的工作，先保持 '+effort+'，核实后再降档。','You felt '+effort+' was too high. Keep it until you check the remaining risks, blockers or unfinished work.'));
 if(!target)
  return fromFeedback('keep',tr('已在','Already at the ')+(delta>0?tr('最高档','highest level'):tr('最低档','lowest level'))+' '+effort,
    tr('你反馈 '+effort+' '+opinion+'。已在记录的'+(delta>0?'最高档，建议把问题拆开验证。':'最低档，建议缩小输入范围。'),'You chose “'+opinion+'” for '+effort+'. '+(delta>0?'You are already at the highest recorded level. Verify one part at a time.':'You are already at the lowest recorded level. Try narrowing the input.')));
 const state=delta>0?'up':delta<0?'down':'keep';
 const title=delta===0?tr('保持 ','')+target:effort+' → '+target;
 const action=delta>0?tr('升到 ','raise'):delta<0?tr('降到 ','lower'):tr('保持 ','keep');
 return fromFeedback(state,title,reason+tr('建议 '+modelTitle(model)+' '+action+target+'。',action+' effort for '+modelTitle(model)+(delta?' to ':' at ')+target+'.'));
}
function storyHint(c,nested=false){
 const a=storyAdvice(c);
 const title=a.title+(a.opinion?tr(' · 因您上次选择「'+a.opinion+'」',' · You chose “'+a.opinion+'”'):'');
 const content='<small>'+tr('换挡建议','Effort suggestion')+'</small><b>'+esc(a.direction)+'</b><span>'+esc(title)+'</span>'+ico('right');
 const cls='story-hint story-'+a.state;
 const attrs='class="'+cls+'" aria-label="'+tr('换挡建议 ','Effort suggestion ')+esc(a.direction+' '+title)+'" title="'+esc(a.why)+'"';
 if(nested)return '<span '+attrs+'>'+content+'</span>';
 return '<button type="button" '+attrs+' data-op="card" data-story-advice data-index="'+data.board.indexOf(c)+'">'+content+'</button>';
}
function storyGear(c){
 const a=storyAdvice(c),t=feedbackCard(c.key);
 const feedback=data.live&&t&&!a.paused&&!a.mismatch?topicFeedback(t):'';
 return '<div class="story-gear" data-gear="'+esc(c.key)+'">'+
  '<div tabindex="-1" class="story-why story-'+a.state+'"><b>'+ico('spark')+tr(' 自动换挡建议　',' Effort suggestion · ')+esc(a.direction+' · '+a.title)+'</b><div>'+esc(a.why)+'</div></div>'+
  feedback+'</div>';
}
// Only generated activity labels are localized. Edits, source excerpts and project names are verbatim.
const storyPhase=r=>r.edited?r.phase:uiText(r.phase);
function storySummary(r){
 if(r.edited)return r.text;
 if(r.origin==='linked')return r.text.split(' → ').map(label=>uiText(label)).join(' → ');
 if(r.origin==='segment'){
  const prefix=r.text.lastIndexOf(' · ');
  if(prefix<0)return uiText(r.text);
  return r.text.slice(0,prefix+3)+uiText(r.text.slice(prefix+3));
 }
 return r.text;
}
function storyPanel(c){
 const text=storyGear(c),rows=data.stories?.[c.key]||[];
 if(!rows.length)return text;
 const node=r=>{
  const first=r.indexes[0],last=r.indexes.at(-1);
  const where=first===0?tr('开场材料 · 待核对','Opening notes · Unverified'):first?turnText(first,last):tr('卡片记录','Card record');
  const title=r.thread!==c.thread?data.reports[r.thread]?.title:'';
  const jump=r.indexes.length?'<button type="button" data-story="source">'+tr('查看原文 ','View source ')+ico('right')+'</button>':'';
  return '<li data-story-id="'+esc(r.id)+'"><div class="story-line"><strong>'+esc(storyPhase(r))+'</strong><span>'+esc([title,where].filter(Boolean).join(' · '))+'</span>'+
   (r.edited?'<span>'+tr('已微调','Edited')+'</span>':'')+'<div>'+jump+'<button type="button" data-story="edit">'+tr('微调','Edit')+'</button></div></div>'+
   '<div class="story-note">'+esc(storySummary(r))+'</div></li>';
 };
 const list=xs=>'<ol class="story-list">'+xs.map(node).join('')+'</ol>';
 const main=rows.filter(r=>r.origin!=='linked'),links=rows.filter(r=>r.origin==='linked');
 const trail=main.length&&links.length?list(main)+'<details class="story-middle"><summary>'+tr('另有 '+links.length+' 段关联讨论',links.length+(links.length===1?' more linked discussion':' more linked discussions'))+'</summary>'+list(links)+'</details>':list(rows);
 const topic=(data.topics||[]).find(g=>g.key===c.key);
 const add=topic&&state.view==='card'?btn('library-source',tr('关联片段','Link turns'),'','data-value="'+esc(c.key)+'"'):'';
 const title=isChat(c)?tr('窗口脉络','Chat timeline'):tr('话题脉络','Topic timeline');
 const head='<div class="lib-head"><h3>'+title+'</h3>'+small(sourceLabel(c.key))+add+'</div>';
 return '<section class="story" data-story-key="'+esc(c.key)+'">'+head+trail+'</section>'+text;
}
/*LOCAL_ONLY*/
const storyBox=el.querySelector('.story-modal');
let storySeq=0;
storyBox.addEventListener('close',()=>{storySeq++;storyBox.replaceChildren()});
const storyRequest=(action,key,fields)=>request(action,key,fields);
function storyDialog(title,content){
 storyBox.innerHTML='<div class="story-top"><h2 id="story-title">'+esc(title)+'</h2><button type="button" class="ah-action" data-dismiss>'+tr('关闭','Close')+'</button></div>'+content;
 storyBox.querySelector('[data-dismiss]').onclick=()=>storyBox.close();
 storyBox.showModal();
}
function storySource(key,r){
 const title=data.reports[r.thread]?.title||data.recent.find(x=>x.id===r.thread)?.title||tr('原对话','Original chat');
 const label=n=>n?tr('第 '+n+' 轮','Turn '+n):tr('开场材料','Opening notes');
 const picker=r.indexes.length>1?'<select class="ah-input" aria-label="'+tr('原文轮次','Source turn')+'">'+r.indexes.map(n=>'<option value="'+n+'">'+label(n)+'</option>').join('')+'</select>':small(label(r.indexes[0]));
 storyDialog(tr('查看原文','View source'),'<div class="story-from">'+esc(title)+'</div><div class="story-tools">'+picker+route(r.thread,tr('回原对话','Open chat'))+'</div>'+
  '<div class="story-excerpt" aria-live="polite"></div>'+meta(tr('仅按需读取这一段。可能含敏感信息的行、代码和过长内容已略去。回原对话可查看完整聊天。',data.demo?'This excerpt is fictional. Open the sample chat for the full exchange.':'Only this excerpt is loaded. Sensitive lines, code and long passages may be omitted. Open the original chat for the full exchange.')));
 const box=storyBox.querySelector('.story-excerpt'),select=storyBox.querySelector('select');
 async function load(){
  const seq=++storySeq;
  box.textContent=tr('正在本机读取…','Reading locally…');
  try{
   const {quotes}=await storyRequest('story_source',key,{id:r.id,index:select?Number(select.value):r.indexes[0]});
   if(seq!==storySeq||!box.isConnected)return;
   const excerpt=q=>q.text.split('\n').map((line,i)=>q.mark===i?'<mark>'+esc(line)+'</mark>':esc(line)).join('\n');
   box.innerHTML=quotes.map(q=>'<article><b>'+({user:tr('你的提问','Your prompt'),final:tr('最终答复','Final answer'),preview:tr('开场摘录','Opening excerpt')})[q.role]+'</b><div>'+excerpt(q)+'</div></article>').join('')||tr('这段没有可显示的原文，请回原对话核对。','No excerpt is available. Check the original chat.');
   const mark=box.querySelector('mark');
   box.scrollTop=mark?box.scrollTop+mark.getBoundingClientRect().top-box.getBoundingClientRect().top-box.clientHeight/3:0;
  }catch(e){if(seq===storySeq)box.textContent=uiText(e.message||'')||tr('读取失败，请回原对话核对。','Could not load this excerpt. Check the original chat.')}
 }
 if(select)select.onchange=load;
 load();
}
function storyEditor(key,r,li){
 storyDialog(tr('微调话题脉络','Edit timeline entry'),'<label>'+tr('阶段','Stage')+'<input class="ah-input" maxlength="16" value="'+esc(storyPhase(r))+'"></label>'+
  '<label>'+tr('摘要','Summary')+'<textarea class="ah-input" maxlength="320" rows="4">'+esc(storySummary(r))+'</textarea></label>'+
  meta(tr('只修改本机这条摘要，保留原文和换挡依据。','Only this timeline entry changes. The original text and evidence for the suggestion stay intact.'))+'<div role="alert"></div><div class="ah-cta"><button class="ah-action ah-go" type="button" data-save>'+tr('保存微调','Save edits')+'</button>'+
  (r.edited?'<button class="ah-action" type="button" data-reset>'+tr('恢复原摘要','Restore summary')+'</button>':'')+'</div>');
 const msg=storyBox.querySelector('[role=alert]'),input=storyBox.querySelector('input'),area=storyBox.querySelector('textarea');
 const controls=storyBox.querySelectorAll('button');
 async function save(reset){
  if(busy)return;
  busy=true;controls.forEach(b=>b.disabled=true);
  try{
   const fields=reset?{id:r.id,reset:true}:{id:r.id,phase:input.value.trim(),text:area.value.trim()};
   const val=await storyRequest('story_edit',key,fields);
   data.stories=val.stories;data.revision=val.revision;
   const current=data.stories[key].find(x=>x.id===r.id);
   li.querySelector('strong').textContent=storyPhase(current);
   li.querySelector('.story-note').textContent=storySummary(current);
   const line=li.querySelector('.story-line');
   line.querySelector('span:nth-of-type(2)')?.remove();
   if(current.edited){const flag=document.createElement('span');flag.textContent=tr('已微调','Edited');line.insertBefore(flag,line.lastElementChild)}
   storyBox.close();
  }catch(e){msg.textContent=uiText(e.message||'')||tr('保存失败，请刷新看板。','Could not save. Refresh the board and try again.')}
  finally{busy=false;controls.forEach(b=>b.disabled=false)}
 }
 storyBox.querySelector('[data-save]').onclick=()=>save(false);
 if(r.edited)storyBox.querySelector('[data-reset]').onclick=()=>save(true);
 area.focus();
}
el.addEventListener('click',e=>{
 if(e.target.closest('[data-story-advice]'))requestAnimationFrame(()=>{
  const why=el.querySelector('.story-why');why?.focus({preventScroll:true});why?.scrollIntoView({block:'center'});
 });
 const b=e.target.closest('[data-story]');
 if(!b||busy)return;
 const li=b.closest('[data-story-id]'),key=b.closest('[data-story-key]').dataset.storyKey;
 const row=data.stories?.[key]?.find(x=>x.id===li.dataset.storyId);
 if(!row)return;
 if(b.dataset.story==='source')storySource(key,row);
 else storyEditor(key,row,li);
});
/*END_LOCAL*/
