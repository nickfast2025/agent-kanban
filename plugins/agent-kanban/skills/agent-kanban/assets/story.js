// Compare only a topic's own configuration, never the latest turn of its parent conversation.
const storyDirections={up:'↑ 升档',down:'↓ 降档',keep:'→ 平档',hold:'→ 平档',start:'起步建议',wait:'暂不判档'};
const storyEfforts=['low','medium','high','xhigh','ultra'];
function automaticAdvice(c){
 const group=(data.topics||[]).find(x=>x.key===c.key);
 const prior=c.draft||{},rep=data.reports?.[c.thread];
 const verdict=(state,title,why)=>({state,direction:storyDirections[state],title,why});
 const hold=reason=>({...verdict('hold',reason+'，暂不调整','目前没有新的执行任务。恢复后，再根据下一步工作选择档位。'),paused:true});
 if(prior.hold&&!c.edited)return hold('任务暂缓');
 const action=c.next||'';
 if(/暂不联系|等.*维护者|等待回复/.test(action))return hold('等待回复');
 const levels=group?.week||[];
 const mismatch=(label,why)=>({...verdict('wait',label,why),mismatch:true});
 const trial=levels.find(g=>g.trials?.length);
 if(trial){
  const a=trial.trials[0];
  return mismatch('先核对模型 · '+modelTitle(trial.model),a.label+' 有 '+a.n+' 轮的请求标签与配置不同。先核对来源，无法据此确认自动路由。');
 }
 const sourceIndex=c.kind==='project'?prior.index:data.chatFeedback?.[c.key]?.index;
 const anchor=sourceIndex>0?rep?.timeline?.find(t=>t.index===sourceIndex&&t.status==='completed'):null;
 const check=anchor&&(data.checkup?.[c.thread]||[]).find(t=>t.index===sourceIndex);
 const label=rep?.activities?.[sourceIndex];
 const turns=c.topicTurns||c.turns||[];
 const rows=c.kind==='topic'?(rep?.timeline||[]).filter(x=>turns.includes(x.index)&&x.status==='completed'):[];
 const mismatched=t=>Object.keys(t.usage_models||{}).some(m=>m!==t.model);
 if(levels.some(g=>g.different)||rows.some(mismatched)||(anchor&&mismatched(anchor)))
  return mismatch('先核对模型','部分请求的模型标签与配置不同，不能据此判断实际路由。');
 const valid=row=>row?.model&&!['auto','mixed','unknown','default'].includes(row.model)&&storyEfforts.includes(row.effort);
 const shift=(row,target,why,scope='')=>{
  if(!valid(row)||!storyEfforts.includes(target))return verdict('wait','档位记录不全',why);
  const from=row.effort,delta=storyEfforts.indexOf(target)-storyEfforts.indexOf(from);
  const direction=delta>0?'up':delta<0?'down':'keep';
  const change=delta?from+' → '+target:'保持 '+from;
  return verdict(direction,change+' · '+(scope||modelTitle(row.model)),why);
 };
 if(c.kind==='pin'){
  if(!valid(anchor))return verdict('wait','缺少档位记录','暂时无法确认本窗口最近完成的一轮所用的档位。');
  const why='依据本窗口第 '+sourceIndex+' 轮'+(label?'「'+label+'」':'')+'。';
  if(check&&['up','down','keep'].includes(check.status))
   return shift(anchor,check.status==='keep'?anchor.effort:check.target,why+check.reason+' 仅供下次处理相似任务时参考。');
  return verdict('hold','先保持 '+anchor.effort,why+'证据有限，暂时沿用这个档位。');
 }
 const choices=levels.flatMap(g=>g.findings.map(f=>({g,f})));
 const focus=choices.filter(({g,f})=>!sourceIndex||label===f.label&&anchor?.model===g.model&&anchor?.effort===g.effort);
 if(focus.length===1){
  const {g,f}=focus[0];
  if(f.status==='up'||f.status==='keep'){
   return shift(g,f.status==='keep'?g.effort:f.target,
    '近 7 天，这个话题的「'+f.label+'」有 '+f.n+' 轮给出相同信号。'+(f.status==='up'?'返工原因标为判断或实现偏差。':'下次同类任务先沿用。'));
  }
  if(f.status==='down'&&f.peer>=3){
   return shift(g,f.target,'近 7 天「'+f.label+'」有 '+f.n+' 轮提示可降档，目标档另有 '+f.peer+' 轮提示可保持。请复核任务难度和结果。');
  }
 }
 if(check&&['up','keep'].includes(check.status)){
  return shift(anchor,check.status==='keep'?anchor.effort:check.target,
   '按进度依据第 '+anchor.index+' 轮'+(label?'「'+label+'」':'')+'判断。'+check.reason+' 仅供下次同类任务参考。');
 }
 const one=rows[0];
 const uniform=valid(one)&&rows.length===turns.length&&rows.every(t=>t.model===one.model&&t.effort===one.effort);
 if(/真实.*(?:验证|续写|跨卡|测试)|验证真实|跨卡测试|实验复现/.test(action)){
  const basis=uniform?one:valid(anchor)?anchor:null;
  if(basis&&check&&check.status!=='unknown')return shift(basis,'high','上次配置为 '+modelTitle(basis.model)+' · '+basis.effort+'。仅按下一步实验建议试用 high，尚无同类验收结果。','仅限实验验证');
  if(basis)return verdict('wait','先核对实验条件',check?.reason||'尚无足够的同类结果。');
  return verdict('start','high · 实验验证','没有单一可核对的原档位，无法判断升降。下一步实验验证可先试 high。');
 }
 if(uniform){
  const name=modelTitle(one.model)+' · '+one.effort;
  if(/(?:查看|调整|打开).*(?:设置|偏好|用量)/.test(action)&&['ultra','xhigh','high'].includes(one.effort))
   return shift(one,'medium','历史配置为 '+name+'。仅在下一步查看设置或用量时试用 medium，不能据此判断此前开发时的档位偏高。','仅查设置或用量');
  return verdict('hold','先保持 '+one.effort+' · 证据有限','已关联 '+rows.length+' 轮使用 '+name+'。缺少同类结果，先沿用，无法判断是否浪费。');
 }
 // Only a consistent, explicitly linked topic can use its own completed outcomes.
 if(group?.feedback&&group.parts?.length){
  const found=group.parts.flatMap(p=>p.indexes.map(i=>data.checkup?.[p.thread]?.find(r=>r.index===i)));
  const wrong=found.find(r=>r?.status==='up'&&r.cause==='reasoning');
  if(wrong)return shift(group.feedback,wrong.target,'这个主题有返工记录，你标记了判断或实现偏差。先试高一档，再核对结果。');
  const passed=found.filter(r=>r?.outcome==='first'&&r.status==='keep');
  if(!group.feedback.caution&&passed.length>=2)
   return shift(group.feedback,group.feedback.effort,'已关联的轮次中，有 '+passed.length+' 轮确认一次搞定，先保持当前档位。');
 }
 return verdict('wait','证据不足',check?.reason||'这个话题暂时缺少可核对的同类记录。可在「按主题」里关联片段。');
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
 const opinion={high:'再省一点',ok:'刚刚好',low:'多用一点'}[vote];
 const reason='因为您上次选择了「'+opinion+'」，'+(feedback.index?'本窗口遇到相似任务时，':'下次处理这个主题时，');
 const delta={high:-1,ok:0,low:1}[vote];
 const target=storyEfforts[rank+delta];
 const fromFeedback=(state,title,why)=>({state,direction:storyDirections[state],title,why,opinion});
 // An unresolved problem or a verified need for more reasoning takes precedence over a downshift.
 if(automatic.state==='up'&&delta<=0)
  return fromFeedback('up',automatic.title,'你反馈 '+effort+' '+opinion+'，但本话题有判断或实现偏差，优先处理返工。'+automatic.why);
 if(feedback.caution&&delta<0)
  return fromFeedback('hold','先保持 '+effort,'你反馈 '+effort+' 偏高。当前有风险、阻碍或未完成的工作，先保持 '+effort+'，核实后再降档。');
 if(!target)
  return fromFeedback('keep','已在'+(delta>0?'最高档':'最低档')+' '+effort,
    '你反馈 '+effort+' '+opinion+'。已在记录的'+(delta>0?'最高档，建议把问题拆开验证。':'最低档，建议缩小输入范围。'));
 const state=delta>0?'up':delta<0?'down':'keep';
 const title=delta===0?'保持 '+target:effort+' → '+target;
 const action=delta>0?'升到 ':delta<0?'降到 ':'保持 ';
 return fromFeedback(state,title,reason+'建议 '+modelTitle(model)+' '+action+target+'。');
}
function storyHint(c,nested=false){
 const a=storyAdvice(c);
 const title=a.title+(a.opinion?' · 因您上次选择「'+a.opinion+'」':'');
 const content='<small>换挡建议</small><b>'+esc(a.direction)+'</b><span>'+esc(title)+'</span>'+ico('right');
 const cls='story-hint story-'+a.state;
 const attrs='class="'+cls+'" aria-label="换挡建议 '+esc(a.direction+' '+title)+'" title="'+esc(a.why)+'"';
 if(nested)return '<span '+attrs+'>'+content+'</span>';
 return '<button type="button" '+attrs+' data-op="card" data-story-advice data-index="'+data.board.indexOf(c)+'">'+content+'</button>';
}
function storyGear(c){
 const a=storyAdvice(c),t=feedbackCard(c.key);
 const feedback=data.live&&t&&!a.paused&&!a.mismatch?topicFeedback(t):'';
 return '<div class="story-gear" data-gear="'+esc(c.key)+'">'+
  '<div tabindex="-1" class="story-why story-'+a.state+'"><b>'+ico('spark')+' 自动换挡建议　'+esc(a.direction+' · '+a.title)+'</b><div>'+esc(a.why)+'</div></div>'+
  feedback+'</div>';
}
function storyPanel(c){
 const text=storyGear(c),rows=data.stories?.[c.key]||[];
 if(!rows.length)return text;
 const node=r=>{
  const first=r.indexes[0],last=r.indexes.at(-1);
  const where=first===0?'开场材料 · 待核对':first?turnText(first,last):'卡片记录';
  const title=r.thread!==c.thread?data.reports[r.thread]?.title:'';
  const jump=r.indexes.length?'<button type="button" data-story="source">查看原文 '+ico('right')+'</button>':'';
  return '<li data-story-id="'+esc(r.id)+'"><div class="story-line"><strong>'+esc(r.phase)+'</strong><span>'+esc([title,where].filter(Boolean).join(' · '))+'</span>'+
   (r.edited?'<span>已微调</span>':'')+'<div>'+jump+'<button type="button" data-story="edit">微调</button></div></div>'+
   '<div class="story-note">'+esc(r.text)+'</div></li>';
 };
 const list=xs=>'<ol class="story-list">'+xs.map(node).join('')+'</ol>';
 const main=rows.filter(r=>r.origin!=='linked'),links=rows.filter(r=>r.origin==='linked');
 const trail=main.length&&links.length?list(main)+'<details class="story-middle"><summary>另有 '+links.length+' 段关联讨论</summary>'+list(links)+'</details>':list(rows);
 const topic=(data.topics||[]).find(g=>g.key===c.key);
 const add=topic&&state.view==='card'?btn('library-source','关联片段','','data-value="'+esc(c.key)+'"'):'';
 const title=isChat(c)?'窗口脉络':'话题脉络';
 const head='<div class="lib-head"><h3>'+title+'</h3>'+small(sourceLabel(c.key))+add+'</div>';
 return '<section class="story" data-story-key="'+esc(c.key)+'">'+head+trail+'</section>'+text;
}
/*LOCAL_ONLY*/
const storyBox=el.querySelector('.story-modal');
let storySeq=0;
storyBox.addEventListener('close',()=>{storySeq++;storyBox.replaceChildren()});
const storyRequest=(action,key,fields)=>request(action,key,fields);
function storyDialog(title,content){
 storyBox.innerHTML='<div class="story-top"><h2 id="story-title">'+esc(title)+'</h2><button type="button" class="ah-action" data-dismiss>关闭</button></div>'+content;
 storyBox.querySelector('[data-dismiss]').onclick=()=>storyBox.close();
 storyBox.showModal();
}
function storySource(key,r){
 const title=data.reports[r.thread]?.title||data.recent.find(x=>x.id===r.thread)?.title||'原对话';
 const label=n=>n?'第 '+n+' 轮':'开场材料';
 const picker=r.indexes.length>1?'<select class="ah-input" aria-label="原文轮次">'+r.indexes.map(n=>'<option value="'+n+'">'+label(n)+'</option>').join('')+'</select>':small(label(r.indexes[0]));
 storyDialog('查看原文','<div class="story-from">'+esc(title)+'</div><div class="story-tools">'+picker+route(r.thread,'回原对话')+'</div>'+
  '<div class="story-excerpt" aria-live="polite"></div>'+meta('仅按需读取这一段。可能含敏感信息的行、代码和过长内容已略去。回原对话可查看完整聊天。'));
 const box=storyBox.querySelector('.story-excerpt'),select=storyBox.querySelector('select');
 async function load(){
  const seq=++storySeq;
  box.textContent='正在本机读取…';
  try{
   const {quotes}=await storyRequest('story_source',key,{id:r.id,index:select?Number(select.value):r.indexes[0]});
   if(seq!==storySeq||!box.isConnected)return;
   const excerpt=q=>q.text.split('\n').map((line,i)=>q.mark===i?'<mark>'+esc(line)+'</mark>':esc(line)).join('\n');
   box.innerHTML=quotes.map(q=>'<article><b>'+({user:'你的提问',final:'最终答复',preview:'开场摘录'})[q.role]+'</b><div>'+excerpt(q)+'</div></article>').join('')||'这段没有可显示的原文，请回原对话核对。';
   const mark=box.querySelector('mark');
   box.scrollTop=mark?box.scrollTop+mark.getBoundingClientRect().top-box.getBoundingClientRect().top-box.clientHeight/3:0;
  }catch(e){if(seq===storySeq)box.textContent=e.message||'读取失败，请回原对话核对。'}
 }
 if(select)select.onchange=load;
 load();
}
function storyEditor(key,r,li){
 storyDialog('微调话题脉络','<label>阶段<input class="ah-input" maxlength="16" value="'+esc(r.phase)+'"></label>'+
  '<label>摘要<textarea class="ah-input" maxlength="320" rows="4">'+esc(r.text)+'</textarea></label>'+
  meta('只修改本机这条摘要，保留原文和换挡依据。')+'<div role="alert"></div><div class="ah-cta"><button class="ah-action ah-go" type="button" data-save>保存微调</button>'+
  (r.edited?'<button class="ah-action" type="button" data-reset>恢复原摘要</button>':'')+'</div>');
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
   li.querySelector('strong').textContent=current.phase;
   li.querySelector('.story-note').textContent=current.text;
   const line=li.querySelector('.story-line');
   line.querySelector('span:nth-of-type(2)')?.remove();
   if(current.edited){const flag=document.createElement('span');flag.textContent='已微调';line.insertBefore(flag,line.lastElementChild)}
   storyBox.close();
  }catch(e){msg.textContent=e.message||'保存失败，请刷新看板。'}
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
