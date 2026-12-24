// Per-turn checkup on reports the user has already put on this board.
const healthVotes={
 get first(){return tr('一次搞定','First try')},
 get rework(){return tr('返工后完成','After rework')},
 get unresolved(){return tr('未解决','Unresolved')}
};
const healthCauses={
 get reasoning(){return tr('判断或实现偏差','Reasoning or code error')},
 get context(){return tr('缺少资料','Missing context')},
 get environment(){return tr('工具或环境','Tools or environment')},
 get changed(){return tr('需求变化','Changed requirements')}
};
const healthUI={days:7,thread:'',show:7,open:''};
function healthRows(days,thread){
 const right=new Date(data.generated),left=new Date(right);
 left.setDate(left.getDate()-days+1);left.setHours(0,0,0,0);right.setHours(23,59,59,999);
 const rows=[];
 for(const [id,entries] of Object.entries(data.checkup||{})){
  const rep=data.reports[id];
  if(!rep||thread&&id!==thread)continue;
  const timeline=new Map(rep.timeline.map(t=>[t.index,t]));
  for(const entry of entries){
   const t=timeline.get(entry.index);
   if(!t||t.status!=='completed')continue;
   const stamp=t.ended_at?Date.parse(t.ended_at):NaN;
   if(days&&(!Number.isFinite(stamp)||stamp<left||stamp>right))continue;
   const recorded=data.board.find(c=>c.thread===id&&c.kind==='project'&&c.draft?.index===entry.index);
   const named=recorded||data.board.find(c=>c.thread===id&&c.kind==='topic'&&c.turns?.includes(entry.index));
   const label=rep.activities?.[entry.index];
   const title=[named?.task,label?uiText(label):''].filter(Boolean).join(' · ')||tr('任务类型待确认','Unclassified task');
   rows.push({...entry,t,id,title,hasTopic:!!label,threadName:rep.title||tr('所选对话','Selected chat'),cost:freshCost(t),stamp:stamp||0});
  }
 }
 return rows.sort((a,b)=>b.stamp-a.stamp||b.index-a.index);
}
const effortFeel={
 get high(){return tr('再省一点','Use less')},
 get ok(){return tr('刚刚好','Just right')},
 get low(){return tr('多用一点','Use more')}
};
const modelTitle=name=>name;
function healthButton(op,key,label,active,extra=''){
 return smallButton('hc-'+op,esc(label),'data-value="'+esc(key)+'" '+extra+(active==null?'':tmSelected(active)));
}
function healthItem(r){
 const t=r.t,active=healthUI.open===r.sample;
 const model=t.model&&t.model!=='mixed'?t.model:tr('模型不确定','Unknown model');
 const config=model+' · '+(t.effort||tr('档位未知','Unknown effort'));
 const status=r.outcome?small(healthVotes[r.outcome]):'';
 const body='<div class="hc-itemhead"><strong>'+esc(r.title)+'</strong>'+status+'</div>'+
  '<div class="hc-source"><span>'+esc(r.threadName)+'</span><b>'+turnText(t.index,t.index)+'</b>'+(r.stamp?esc(when(t.ended_at)):'')+'</div>'+
  '<div class="hc-plan"><span>'+esc(config)+'</span></div>'+
  '<div class="hc-stats"><span>'+ (r.cost==null?tr('用量不完整','Incomplete usage'):usageTokens(r.cost))+'</span><span>'+
  (t.requests?num(t.requests)+tr(' 次请求',t.requests===1?' request':' requests'):tr('请求次数未知','Unknown request count'))+'</span>'+
  healthButton('expand',r.sample,active?tr('收起依据','Hide evidence'):tr('查看依据','Show evidence'),null,'aria-expanded="'+active+'"')+'</div>';
 let evidence='';
 if(active){
  const facts=r.cost==null?tr('缺少完整用量，不按零计算。','Incomplete totals were excluded. '):num(t.input_tokens-t.cached_input_tokens)+tr(' 未缓存输入 + ',' uncached input + ')+num(t.output_tokens)+tr(' 输出，另有 ',' output, plus ')+num(t.cached_input_tokens)+tr(' 缓存输入。',' cached input. ');
  const guide=t.requests&&r.cost!=null?tr('平均每次请求 '+num(Math.round(r.cost/t.requests))+' Token。请求次数包含正常的多步工作，不能直接视作返工。','Average per request was '+usageTokens(Math.round(r.cost/t.requests))+'. Multi-step work can involve several requests without rework. '):tr('无法据此推断返工次数。','The number of retries is unknown. ');
  const infoHints=data.reports[r.id].assessmentHints?.[r.index]||[];
  const context=infoHints.includes('validation')?tr('答复提到了测试或实测结果，尚不能代替验收。','The response mentions a test or measurement. Verify the result before accepting it.'):'';
  evidence='<div class="hc-evidence"><b>'+tr('用量明细','Usage breakdown')+'</b>'+
   small(facts+guide+context)+'<div class="tm-line">'+route(r.id,tr('回原对话','Open chat'))+reportBtn(r.id,tr('模型复盘','Model review'))+'</div></div>';
 }
 const choices=(op,options,value)=>Object.entries(options).map(([k,label])=>healthButton(op,k,label,value===k)).join('');
 let feedback=data.live?'<div class="hc-rating"><span>'+tr('结果','Outcome')+'</span>'+choices('vote',healthVotes,r.outcome)+'</div>':'';
 if(data.live&&['unresolved','rework'].includes(r.outcome)){
  feedback+='<div class="hc-rating hc-reason"><span>'+tr('主要原因','Main reason')+'</span>'+choices('cause',healthCauses,r.cause)+'</div>';
 }
 if(r.outcome)feedback+=small(tr('已记录 · ','Recorded · ')+healthVotes[r.outcome]+(r.cause?' · '+healthCauses[r.cause]:'')+(data.live?tr('。再点已选项可撤销。','. Select again to undo.'):''));
 return '<article class="hc-item" data-sample="'+r.sample+'">'+body+evidence+(active?feedback:'')+'</article>';
}
function healthView(){
 const q=healthUI;
 if(!data.checkup)return empty(tr('请从 Start-Local.cmd 重新打开看板以使用逐轮记录。','Open the board with Start-Local.cmd to review individual turns.'));
 if(!data.checkup[q.thread])q.thread='';
 const rows=healthRows(q.days,q.thread);
 const dates=[[1,tr('今天','Today')],[7,tr('近 7 天','Last 7 days')],[30,tr('近 30 天','Last 30 days')],[0,tr('全部','All')]].map(([n,label])=>healthButton('days',n,label,n===q.days)).join('');
 const list=Object.keys(data.checkup).filter(k=>data.reports[k]);
 const opts=list.map((k,i)=>'<option value="'+i+'"'+(q.thread===k?' selected':'')+'>'+esc(data.reports[k].title||tr('所选对话','Selected chat'))+'</option>').join('');
 const head='<div class="hc-head"><h2>'+tr('逐轮依据和用量','Evidence and usage by turn')+'</h2><div class="tm-range">'+dates+'</div></div>'+
  '<div class="hc-sourcepick"><select class="ah-input" data-check-thread aria-label="'+tr('按对话筛选','Filter by chat')+'"><option value="">'+tr('已读取的对话 · '+list.length+' 条','Loaded chats · '+list.length)+'</option>'+opts+'</select>'+
  '<span>'+tr('已结束 '+num(rows.length)+' 轮',usageTurns(rows.length)+' completed')+'</span></div>';
 return '<section class="hc-wrap">'+head+meta(tr('按时间倒序。只统计已读取的完整轮次，点击「查看依据」可记录结果。','Completed turns from loaded chats, newest first. Select “Show evidence” to record the outcome.'))+
  (rows.length?rows.slice(0,q.show).map(healthItem).join(''):
    empty(list.length?tr('这个时段没有已结束的轮次。可切换到「全部」。','No completed turns in this period. Try “All”.'):tr('暂时没有已读取的对话。','No chats loaded yet.')))+
  (q.show<rows.length?'<div class="hc-more">'+healthButton('more','', tr('查看更多 · 还有 '+num(rows.length-q.show)+' 轮','Show more · '+usageTurns(rows.length-q.show)+' left'),null)+'</div>':'')+'</section>';
}
function healthSelect(value){
 healthUI.thread=value===''?'':Object.keys(data.checkup).filter(k=>data.reports[k])[Number(value)]||'';
 Object.assign(healthUI,{open:'',show:7});
 render();
}
async function healthAction(op,b){
 const q=healthUI,val=b.dataset.value,key=b.closest('[data-sample]')?.dataset.sample;
 const top=b.closest('[data-sample]')?.getBoundingClientRect().top;
 if(op==='hc-days'){Object.assign(q,{days:Number(val),show:7,open:''})}
 if(op==='hc-more')q.show+=10;
 if(op==='hc-expand')q.open=q.open===key?'':key;
 if(op==='hc-vote'||op==='hc-cause'){
  const item=healthRows(q.days,q.thread).find(r=>r.sample===key);
  if(!item)return;
  const fields=op==='hc-vote'?{outcome:item.outcome===val?'clear':val}:{outcome:item.outcome,cause:item.cause===val?null:val};
  if(!await write('checkup_vote',key,fields))return;
  const rows=healthRows(q.days,q.thread),after=rows.find(r=>r.sample===key);
  if(!after){render();return}
  q.show=Math.max(q.show,rows.indexOf(after)+1);
  q.open=key;
  notice(fields.outcome==='clear'?tr('反馈已撤销','Feedback removed'):tr('已记录 · ','Recorded · ')+healthVotes[after.outcome]);
 }
 render();
 if(key){
  const row=el.querySelector('[data-sample="'+key+'"]');
  if(row&&Number.isFinite(top))window.scrollBy(0,row.getBoundingClientRect().top-top);
 }
}
