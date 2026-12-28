// Overview totals come from the account-scoped list. Topic rows are a different view,
// never an extra amount to add to that total.
const review={tab:'total',page:0,cache:null,pending:null};
function resetReview(){
 review.tab='total';review.page=0;
 state.report='';delete state.backReport;
}
function reviewTabs(){
 return '<div class="rv-tabs" role="group" aria-label="'+tr('用量范围','Usage view')+'">'+
  [['total',tr('总量','Total')],['chat',tr('按对话','By chat')],['topic',tr('按主题','By topic')]].map(([key,label])=>
   smallButton('review-tab',label,'data-value="'+key+'"'+tmSelected(review.tab===key))).join('')+'</div>';
}
function volumeCells(inputs,output,cached){
 const cell=(name,value)=>'<div><span>'+name+'</span><strong>'+num(value)+'</strong></div>';
 return '<div class="ah-usagegrid">'+cell(tr('未缓存输入','Uncached input'),inputs)+cell(tr('输出','Output'),output)+cell(tr('缓存输入','Cached input'),cached)+'</div>'+
   small(tr('扣除缓存后，未缓存输入和输出合计 '+num(inputs+output)+' Token。','Uncached input and output total '+usageTokens(inputs+output)+'.'));
}
function totalVolume(value,label=tr('Token · 含缓存',(value===1?'token':'tokens')+' · Includes cached input')){
 return '<div class="tm-main">'+num(value)+' <span class="tm-unit">'+esc(label)+'</span></div>';
}
function totalsPanel(r){
 const missing=r.scope-r.indexed, indexOnly=r.indexed-r.sessions;
 const summary='<div class="rv-top"><strong>'+tr('Codex 最近对话',data.demo?'Sample Codex chats':'Recent Codex chats')+'</strong>'+btn('review-refresh',ico('sync')+tr(' 更新',' Refresh'))+'</div>';
 if(!r.indexed)return summary+empty(tr('当前最近列表没有可核对的累计读数。','No totals are available for these chats.'));
 const detail=r.missing.length?'<details class="tm-missing"><summary>'+tr(indexOnly+' 条仅有索引总量','Index totals only · '+usageChats(indexOnly))+
   (missing?' · '+tr(missing+' 条未计入',usageChats(missing)+' excluded'):'')+'</summary>'+
   r.missing.map(i=>meta(data.recent[i].title+(r.indexOnly[data.recent[i].id]!=null?tr(' · 仅索引',' · Index only'):tr(' · 未计入',' · Excluded')))).join('')+'</details>':'';
 const split=r.sessions?'<div class="tm-breakdown"><strong>'+tr('可拆分明细 · ','Breakdown · ')+usageChats(r.sessions)+'</strong>'+
   volumeCells(r.fresh,r.output,r.cached)+'</div>':'';
 return summary+totalVolume(r.inclusive)+small(tr('已统计 '+r.indexed+' / '+r.scope+' 条对话 · 每条对话只计一次','Counted '+r.indexed+' of '+usageChats(r.scope)+' · '+(data.demo?'Each sample chat counts once':'Each chat counts once')))+
   detail+split+meta(tr('明细已包含在总量里。使用本机最近列表的累计读数，日志缺失时采用索引总量。用量不等于账单。',data.demo?'The total includes this breakdown and all cached input in the sample chats. This is fictional usage.':'The breakdown is part of the total. Missing logs use the index total for that chat. Usage does not show the amount billed.'));
}
function cardUsageLink(card){
 const topic=(data.topics||[]).find(t=>t.key===card.key);
 if(topic){
  const u=topicUsage(topic,data.reports);
  return u.count?btn('review-topic',ico('chart')+usageTokens(u.total)+tr(' · 含缓存',' · Includes cache')+(u.missing?tr(' · 部分轮次',' · Partial data'):''),
   'ah-link','data-value="'+esc(topic.key)+'"'):'';
 }
 const u=chatUsage(data.reports[card.thread]);
 return u?reportBtn(card.thread,ico('chart')+usageTokens(u.total)+tr(' · 整条对话含缓存',' · Whole chat, including cache'),'ah-link'):'';
}
function topicUsageDetail(key){
 const topic=(data.topics||[]).find(t=>t.key===key);
 return topic?shiftPanel.render(key)+topicPanel(topic,true):'';
}
function topicPanel(topic,smallView=false){
 const u=topicUsage(topic,data.reports);
 const open=smallView?'':btn('topic-open',tr('查看脉络','View timeline'),'ah-link','data-value="'+esc(topic.key)+'"');
 const summary=u.count?usageTokens(u.total):tr('暂无可核对用量','No usage data');
 const details=u.segments.map(s=>{
  const lo=s.turns[0],hi=s.turns.at(-1);
  const range=hi-lo+1===s.turns.length?turnText(lo,hi):tr('第 '+s.turns.join('、')+' 轮','Turns '+s.turns.join(', '));
  return info(s.title,range+' · '+(s.missing===s.turns.length?tr('读数不完整','Incomplete data'):usageTokens(s.total)+(s.missing?tr(' · 部分轮次',' · Partial data'):'')));
 }).join('');
 const counted=usageTurns(u.count)+tr('已计入',' counted')+(u.missing?' · '+usageTurns(u.missing)+tr('缺少完整读数',' with incomplete data'):'');
 const body=(u.count?volumeCells(u.inputs,u.output,u.cached):'')+
  u.models.map(g=>info(g.name,usageTurns(g.count)+' · '+usageTokens(g.total))).join('')+details;
 const caption=u.count||u.missing?counted:tr('没有已关联的完整轮次，未分摊整条对话的用量。','No complete turns are linked. The chat total is not assigned to this topic.');
 if(smallView)return '<details class="rv-mini"><summary>'+tr('主题用量 · ','Topic usage · ')+summary+(u.count?tr(' · 含缓存',' · Includes cache'):'')+'</summary>'+meta(caption)+body+'</details>';
 return '<article class="ah-card rv-topic"><div class="rv-top"><strong>'+esc(topic.name)+'</strong>'+open+'</div>'+
  '<div class="rv-number">'+summary+'</div>'+small(sourceLabel(topic.key)+' · '+caption)+
  (body?'<details><summary>'+tr('用量明细与来源','Breakdown and sources')+'</summary>'+body+'</details>':'')+'</article>';
}
function topicReview(){
 const list=data.topics||[];
 const focus=state.usageTopic;
 const topics=focus?[...list].sort((l,r)=>Number(r.key===focus)-Number(l.key===focus)):list;
 return '<div class="rv-top"><strong>'+topics.length+tr(' 个主题 · 含缓存',(topics.length===1?' topic':' topics')+' · Includes cache')+'</strong>'+btn('recent',tr('找对话','Find chats'))+'</div>'+
  meta(tr('只计入已关联轮次。主题内去重，不同主题可能共享轮次，不能直接相加。','Each linked turn counts once per topic. Topics may overlap, so adding their totals can double-count usage.'))+
   (topics.length?shiftPanel.render(topics[0].key,true):'')+
  (topics.map(t=>topicPanel(t)).join('')||empty(tr('在「找对话」选择「提取主题」，手动关联一个片段即可。','Go to Find chats and extract a topic to link a range of turns.')));
}
function usageList(r){
 const rows=data.recent, size=8;
 review.page=Math.min(review.page,Math.max(0,Math.ceil(rows.length/size)-1));
 const start=review.page*size;
 const pages=rows.length>size?'<div class="ah-pager">'+
  btn('review-prev',ico('left'),'','aria-label="'+tr('上一页','Previous page')+'" '+(start?'':'disabled'))+
  small((review.page+1)+' / '+Math.ceil(rows.length/size))+
  btn('review-next',ico('right'),'','aria-label="'+tr('下一页','Next page')+'" '+(start+size<rows.length?'':'disabled'))+'</div>':'';
 const list=rows.slice(start,start+size).map(row=>{
  const total=r.byChat[row.id];
  const indexOnly=r.indexOnly[row.id]!=null;
  const title=total!=null?usageTokens(total):tr('缺少读数','No data');
  const detail=indexOnly?tr('仅索引总量','Index total only'):data.reports[row.id]?tr('已有逐轮报告','Turn report available'):tr('可按需读逐轮报告','Load turns on demand');
  return '<button type="button" class="rv-row" data-op="review-chat" data-chat="'+esc(row.id)+'"><span><b>'+esc(row.title)+'</b>'+
   small(when(row.updated)+' · '+detail)+'</span><strong>'+title+'</strong>'+ico('right')+'</button>';
 }).join('');
 return '<div class="rv-top"><strong>'+rows.length+tr(' 条最近对话 · 含缓存',(rows.length===1?' recent chat':' recent chats')+' · Includes cache')+'</strong>'+pages+'</div>'+list;
}
function chooseReport(id){
 state.report='';
 if(!id)return;
 if(Object.hasOwn(data.reports,id)||review.cache?.indexOnly[id]!=null)state.report=id;
 else if(data.recent.some(r=>r.id===id))state={...state,view:'ask',intent:'analyze',ask:id,askFrom:'models'};
}
function chatReview(){
 const id=state.report;
 const records=Object.entries(data.reports);
 const others=data.live?data.recent.filter(r=>!Object.hasOwn(data.reports,r.id)):[];
 const option=(key,title)=>'<option value="'+esc(key)+'"'+(id===key?' selected':'')+'>'+esc(title)+'</option>';
 const group=(label,rows)=>rows.length?'<optgroup label="'+label+' · '+rows.length+'">'+rows.join('')+'</optgroup>':'';
 const picker='<div class="ah-stem rv-picker"><select data-report aria-label="'+tr('选择复盘对话','Choose a chat to review')+'">'+option('',tr('所有最近对话','All recent chats'))+
  group(tr('已有逐轮报告','Turn report available'),records.map(([k,r])=>option(k,r.title)))+
  group(tr('其他最近对话','Other recent chats'),others.map(r=>option(r.id,r.title+' · '+when(r.updated))))+'</select>'+
  (id&&data.live&&data.recent.some(x=>x.id===id)?chatbtn('analyze',{id},tr('重新读取用量','Reload usage')):'')+'</div>';
 if(!id)return picker+'<div data-recent-usage></div>';
 const report=data.reports[id],indexTotal=review.cache?.indexOnly[id];
 if(!report)return picker+(indexTotal==null?empty(tr('暂时没有可核对的用量。','Usage data is unavailable.')):'<section class="ah-card"><strong>'+tr('本机索引总量','Local index total')+'</strong>'+
    totalVolume(indexTotal)+meta(tr('只有总量，无法核对逐轮明细。','Only the total is available. Individual turn counts are missing.'))+route(id,tr('回原对话','Open chat'))+'</section>');
 const value=chatUsage(report);
 const summary=value?totalVolume(value.total)+volumeCells(value.inputs,value.output,value.cached):empty(tr('累计记录不完整。','The cumulative total is incomplete.'));
 return picker+'<section class="ah-card"><div class="rv-top"><strong>'+esc(report.title)+'</strong>'+route(id,tr('回原对话','Open chat'))+'</div>'+
  (report.asof?meta(tr('历史快照 · ','Snapshot · ')+when(report.asof)):'')+summary+
  '<details><summary>'+tr('模型配置与记录 · ','Model settings · ')+usageTurns(report.turns)+'</summary>'+
  (report.models||[]).map(m=>info([m.model||tr('未注明模型','Unspecified model'),m.effort].filter(Boolean).join(' · '),usageTurns(m.turns))).join('')+
  meta(tr('记录的是对话配置，无法据此确认后台实际模型。','These settings show the chat configuration. They cannot confirm which model served each request.'))+(report.warnings||[]).map(w=>warning(uiText(w))).join('')+'</details></section>'+shiftPanel.render('chat:'+id)+chart(report);
}
function modelView(){
 const live=data.live&&data.recent.length;
 if(!live){
  review.tab='chat';
  if(!state.report)state.report=Object.keys(data.reports)[0]||'';
  return state.report?chatReview():empty(tr('暂无模型记录。请打开本地交互版。','No model records yet. Open the local board to load chat data.'));
 }
 return reviewTabs()+(review.tab==='topic'?topicReview():review.tab==='chat'?chatReview():
   '<section class="ah-card" data-recent-usage></section>'+shiftPanel.render('all',true));
}
async function loadReview(refresh=false){
 const box=el.querySelector('[data-recent-usage]');
 if(!box)return;
 const snapshot=data;
 box.setAttribute('aria-busy','true');
 try{
  if(refresh)review.cache=null;
  if(!review.cache){
   box.innerHTML=meta(tr('正在读取本机累计用量…','Loading usage totals…'));
   const r=await request('recent_usage','recent');
   if(data!==snapshot||!box.isConnected)return;
   review.cache=r;
  }
  if(box.isConnected)box.innerHTML=review.tab==='chat'?usageList(review.cache):totalsPanel(review.cache);
 }catch{box.innerHTML=meta(tr('暂时无法核对总量，请刷新看板后重试。','Could not read the total. Refresh the board and try again.'))+btn('review-refresh',tr('重试','Retry'))}
 finally{box.removeAttribute('aria-busy')}
}
function reviewAction(op,button){
 const v=button.dataset.value;
 if(op==='review-refresh'){loadReview(true);return}
 if(op==='review-tab'){resetReview();review.tab=v;delete state.usageTopic}
 if(op==='review-prev')review.page=Math.max(0,review.page-1);
 if(op==='review-next')review.page++;
 if(op==='review-chat')chooseReport(button.dataset.chat);
 if(op==='review-topic'){
  review.tab='topic';
  state={...state,view:'models',usageTopic:v,backReport:state.view,report:''};
 }
 render();
}
function cost(t){
 if(t.status!=='completed')return null;
 if(state.metric==='all')return t.total_tokens;
 if(state.metric==='out')return t.output_tokens;
 return freshCost(t);
}
function typical(rows){
 const xs=rows.map(cost).filter(Number.isFinite).sort((a,b)=>a-b);
 if(!xs.length)return null;
 return (xs[Math.floor(xs.length/2)]+xs[Math.floor((xs.length-1)/2)])/2;
}
function chart(t){
 const rows=t.timeline||[];
 if(!rows.length)return '';
 const options=[['fresh',tr('未缓存输入 + 输出','Uncached input + output')],['all',tr('全部 Token，含缓存','All tokens, including cache')],['out',tr('仅输出 Token','Output only')]];
 let out='<section class="ah-card"><div class="ah-strip"><strong>'+tr('每轮 Token 中位数','Median tokens per turn')+'</strong><select data-unit aria-label="'+tr('用量口径','Usage metric')+'">'+options.map(([id,name])=>'<option value="'+id+'" '+((state.metric||'fresh')===id?'selected':'')+'>'+name+'</option>').join('')+'</select></div>';
 const models=[...new Set(rows.map(r=>r.model))],buckets=[];
 for(const model of models){
  const group=rows.filter(r=>r.model===model);
  for(const effort of [...new Set(group.map(t=>t.effort))].sort((a,b)=>order.indexOf(a)-order.indexOf(b))){
   const segment=group.filter(t=>t.effort===effort&&Number.isFinite(cost(t)));
   if(segment.length)buckets.push({model,effort,n:segment.length,value:typical(segment)});
  }
 }
 const max=Math.max(1,...buckets.map(b=>b.value)),used=buckets.reduce((a,b)=>a+b.n,0);
 out+='<div class="ah-mini">'+esc(models.length===1?(models[0]||tr('模型未知','Unknown model')):tr('按模型和档位分组','Grouped by model and effort'))+' · '+used+' / '+usageTurns(t.turns)+tr('有可比读数',' with comparable usage')+'</div>';
 for(const b of buckets){
  out+='<div class="ah-scale"><span>'+esc((models.length>1?(b.model||tr('未知','Unknown'))+' · ':'')+(b.effort||tr('未知','Unknown')))+' <small class="ah-small">'+usageTurns(b.n)+'</small></span><div class="ah-track"><div style="width:'+(100*b.value/max)+'%"></div></div><span>'+num(b.value)+'</span></div>';
 }
 out+=meta(tr('只纳入有用量的已结束轮次。各轮任务不同，消耗差异不能直接解释为节省比例。','Only completed turns with usage data are included. Different tasks can use different amounts, so this chart cannot establish savings.'));
 return out+'</section>';
}
