// Per-turn checkup on reports the user has already put on this board.
const healthVotes={first:'一次搞定',rework:'返工后完成',unresolved:'未解决'};
const healthCauses={reasoning:'判断或实现偏差',context:'缺少资料',environment:'工具或环境',changed:'需求变化'};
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
   const title=[named?.task,label].filter(Boolean).join(' · ')||'任务类型待确认';
   rows.push({...entry,t,id,title,hasTopic:!!label,threadName:rep.title||'所选对话',cost:freshCost(t),stamp:stamp||0});
  }
 }
 return rows.sort((a,b)=>b.stamp-a.stamp||b.index-a.index);
}
const effortFeel={high:'再省一点',ok:'刚刚好',low:'多用一点'};
const modelTitle=name=>name;
function healthButton(op,key,label,active,extra=''){
 return smallButton('hc-'+op,esc(label),'data-value="'+esc(key)+'" '+extra+(active==null?'':tmSelected(active)));
}
function healthItem(r){
 const t=r.t,active=healthUI.open===r.sample;
 const model=t.model&&t.model!=='mixed'?t.model:'模型不确定';
 const config=model+' · '+(t.effort||'档位未知');
 const status=r.outcome?small(healthVotes[r.outcome]):'';
 const body='<div class="hc-itemhead"><strong>'+esc(r.title)+'</strong>'+status+'</div>'+
  '<div class="hc-source"><span>'+esc(r.threadName)+'</span><b>第 '+t.index+' 轮</b>'+(r.stamp?esc(when(t.ended_at)):'')+'</div>'+
  '<div class="hc-plan"><span>'+esc(config)+'</span></div>'+
  '<div class="hc-stats"><span>'+ (r.cost==null?'用量不完整':num(r.cost)+' Token')+'</span><span>'+
  (t.requests?num(t.requests)+' 次请求':'请求次数未知')+'</span>'+
  healthButton('expand',r.sample,active?'收起依据':'查看依据',null,'aria-expanded="'+active+'"')+'</div>';
 let evidence='';
 if(active){
  const facts=r.cost==null?'缺少完整用量，不按零计算。':num(t.input_tokens-t.cached_input_tokens)+' 未缓存输入 + '+num(t.output_tokens)+' 输出，另有 '+num(t.cached_input_tokens)+' 缓存输入。';
  const guide=t.requests&&r.cost!=null?'平均每次请求 '+num(Math.round(r.cost/t.requests))+' Token。请求次数包含正常的多步工作，不能直接视作返工。':'无法据此推断返工次数。';
  const infoHints=data.reports[r.id].assessmentHints?.[r.index]||[];
  const context=infoHints.includes('validation')?'答复提到了测试或实测结果，尚不能代替验收。':'';
  evidence='<div class="hc-evidence"><b>用量明细</b>'+
   small(facts+guide+context)+'<div class="tm-line">'+route(r.id,'回原对话')+reportBtn(r.id,'模型复盘')+'</div></div>';
 }
 const choices=(op,options,value)=>Object.entries(options).map(([k,label])=>healthButton(op,k,label,value===k)).join('');
 let feedback=data.live?'<div class="hc-rating"><span>结果</span>'+choices('vote',healthVotes,r.outcome)+'</div>':'';
 if(data.live&&['unresolved','rework'].includes(r.outcome)){
  feedback+='<div class="hc-rating hc-reason"><span>主要原因</span>'+choices('cause',healthCauses,r.cause)+'</div>';
 }
 if(r.outcome)feedback+=small('已记录 · '+healthVotes[r.outcome]+(r.cause?' · '+healthCauses[r.cause]:'')+(data.live?'。再点已选项可撤销。':''));
 return '<article class="hc-item" data-sample="'+r.sample+'">'+body+evidence+(active?feedback:'')+'</article>';
}
function healthView(){
 const q=healthUI;
 if(!data.checkup)return empty('请从 Start-Local.cmd 重新打开看板以使用逐轮记录。');
 if(!data.checkup[q.thread])q.thread='';
 const rows=healthRows(q.days,q.thread);
 const dates=[[1,'今天'],[7,'近 7 天'],[30,'近 30 天'],[0,'全部']].map(([n,label])=>healthButton('days',n,label,n===q.days)).join('');
 const list=Object.keys(data.checkup).filter(k=>data.reports[k]);
 const opts=list.map((k,i)=>'<option value="'+i+'"'+(q.thread===k?' selected':'')+'>'+esc(data.reports[k].title||'所选对话')+'</option>').join('');
 const head='<div class="hc-head"><h2>逐轮依据和用量</h2><div class="tm-range">'+dates+'</div></div>'+
  '<div class="hc-sourcepick"><select class="ah-input" data-check-thread aria-label="按对话筛选"><option value="">已读取的对话 · '+list.length+' 条</option>'+opts+'</select>'+
  '<span>已结束 '+num(rows.length)+' 轮</span></div>';
 return '<section class="hc-wrap">'+head+meta('按时间倒序。只统计已读取的完整轮次，点击「查看依据」可记录结果。')+
  (rows.length?rows.slice(0,q.show).map(healthItem).join(''):
    empty(list.length?'这个时段没有已结束的轮次。可切换到「全部」。':'暂时没有已读取的对话。'))+
  (q.show<rows.length?'<div class="hc-more">'+healthButton('more','', '查看更多 · 还有 '+num(rows.length-q.show)+' 轮',null)+'</div>':'')+'</section>';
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
  notice(fields.outcome==='clear'?'反馈已撤销':'已记录 · '+healthVotes[after.outcome]);
 }
 render();
 if(key){
  const row=el.querySelector('[data-sample="'+key+'"]');
  if(row&&Number.isFinite(top))window.scrollBy(0,row.getBoundingClientRect().top-top);
 }
}
