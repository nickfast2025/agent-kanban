// Overview totals come from the account-scoped list. Topic rows are a different view,
// never an extra amount to add to that total.
const review={tab:'total',page:0,cache:null,pending:null};
function resetReview(){
 review.tab='total';review.page=0;
 state.report='';delete state.backReport;
}
function reviewTabs(){
 return '<div class="rv-tabs" role="group" aria-label="用量范围">'+
  [['total','总量'],['chat','按对话'],['topic','按主题']].map(([key,label])=>
   smallButton('review-tab',label,'data-value="'+key+'"'+tmSelected(review.tab===key))).join('')+'</div>';
}
function volumeCells(inputs,output,cached){
 const cell=(name,value)=>'<div><span>'+name+'</span><strong>'+num(value)+'</strong></div>';
 return '<div class="ah-usagegrid">'+cell('未缓存输入',inputs)+cell('输出',output)+cell('缓存输入',cached)+'</div>'+
   small('扣除缓存后，未缓存输入和输出合计 '+num(inputs+output)+' Token。');
}
function totalVolume(value,label='Token · 含缓存'){
 return '<div class="tm-main">'+num(value)+' <span class="tm-unit">'+esc(label)+'</span></div>';
}
function totalsPanel(r){
 const missing=r.scope-r.indexed, indexOnly=r.indexed-r.sessions;
 const summary='<div class="rv-top"><strong>Codex 最近对话</strong>'+btn('review-refresh',ico('sync')+' 更新')+'</div>';
 if(!r.indexed)return summary+empty('当前最近列表没有可核对的累计读数。');
 const detail=r.missing.length?'<details class="tm-missing"><summary>'+indexOnly+' 条仅有索引总量'+
   (missing?' · '+missing+' 条未计入':'')+'</summary>'+
   r.missing.map(i=>meta(data.recent[i].title+(r.indexOnly[data.recent[i].id]!=null?' · 仅索引':' · 未计入'))).join('')+'</details>':'';
 const split=r.sessions?'<div class="tm-breakdown"><strong>可拆分明细 · '+r.sessions+' 条对话</strong>'+
   volumeCells(r.fresh,r.output,r.cached)+'</div>':'';
 return summary+totalVolume(r.inclusive)+small('已统计 '+r.indexed+' / '+r.scope+' 条对话 · 每条对话只计一次')+
   detail+split+meta('明细已包含在总量里。使用本机最近列表的累计读数，日志缺失时采用索引总量。用量不等于账单。');
}
function cardUsageLink(card){
 const topic=(data.topics||[]).find(t=>t.key===card.key);
 if(topic){
  const u=topicUsage(topic,data.reports);
  return u.count?btn('review-topic',ico('chart')+num(u.total)+' Token · 含缓存'+(u.missing?' · 部分轮次':''),
   'ah-link','data-value="'+esc(topic.key)+'"'):'';
 }
 const u=chatUsage(data.reports[card.thread]);
 return u?reportBtn(card.thread,ico('chart')+num(u.total)+' Token · 整条对话含缓存','ah-link'):'';
}
function topicUsageDetail(key){
 const topic=(data.topics||[]).find(t=>t.key===key);
 return topic?topicPanel(topic,true):'';
}
function topicPanel(topic,smallView=false){
 const u=topicUsage(topic,data.reports);
 const open=smallView?'':btn('topic-open','查看脉络','ah-link','data-value="'+esc(topic.key)+'"');
 const summary=u.count?num(u.total)+' Token':'暂无可核对用量';
 const details=u.segments.map(s=>{
  const lo=s.turns[0],hi=s.turns.at(-1);
  const range=hi-lo+1===s.turns.length?turnText(lo,hi):'第 '+s.turns.join('、')+' 轮';
  return info(s.title,range+' · '+(s.missing===s.turns.length?'读数不完整':num(s.total)+' Token'+(s.missing?' · 部分轮次':'')));
 }).join('');
 const counted=u.count+' 轮已计入'+(u.missing?' · '+u.missing+' 轮缺少完整读数':'');
 const body=(u.count?volumeCells(u.inputs,u.output,u.cached):'')+
  u.models.map(g=>info(g.name,g.count+' 轮 · '+num(g.total)+' Token')).join('')+details;
 const caption=u.count||u.missing?counted:'没有已关联的完整轮次，未分摊整条对话的用量。';
 if(smallView)return '<details class="rv-mini"><summary>主题用量 · '+summary+(u.count?' · 含缓存':'')+'</summary>'+meta(caption)+body+'</details>';
 return '<article class="ah-card rv-topic"><div class="rv-top"><strong>'+esc(topic.name)+'</strong>'+open+'</div>'+
  '<div class="rv-number">'+summary+'</div>'+small(sourceLabel(topic.key)+' · '+caption)+
  (body?'<details><summary>用量明细与来源</summary>'+body+'</details>':'')+'</article>';
}
function topicReview(){
 const list=data.topics||[];
 const focus=state.usageTopic;
 const topics=focus?[...list].sort((l,r)=>Number(r.key===focus)-Number(l.key===focus)):list;
 return '<div class="rv-top"><strong>'+topics.length+' 个主题 · 含缓存</strong>'+btn('recent','找对话')+'</div>'+
  meta('只计入已关联轮次。主题内去重，不同主题可能共享轮次，不能直接相加。')+
  (topics.map(t=>topicPanel(t)).join('')||empty('在「找对话」选择「提取主题」，手动关联一个片段即可。'));
}
function usageList(r){
 const rows=data.recent, size=8;
 review.page=Math.min(review.page,Math.max(0,Math.ceil(rows.length/size)-1));
 const start=review.page*size;
 const pages=rows.length>size?'<div class="ah-pager">'+
  btn('review-prev',ico('left'),'','aria-label="上一页" '+(start?'':'disabled'))+
  small((review.page+1)+' / '+Math.ceil(rows.length/size))+
  btn('review-next',ico('right'),'','aria-label="下一页" '+(start+size<rows.length?'':'disabled'))+'</div>':'';
 const list=rows.slice(start,start+size).map(row=>{
  const total=r.byChat[row.id];
  const indexOnly=r.indexOnly[row.id]!=null;
  const title=total!=null?num(total)+' Token':'缺少读数';
  const detail=indexOnly?'仅索引总量':data.reports[row.id]?'已有逐轮报告':'可按需读逐轮报告';
  return '<button type="button" class="rv-row" data-op="review-chat" data-chat="'+esc(row.id)+'"><span><b>'+esc(row.title)+'</b>'+
   small(when(row.updated)+' · '+detail)+'</span><strong>'+title+'</strong>'+ico('right')+'</button>';
 }).join('');
 return '<div class="rv-top"><strong>'+rows.length+' 条最近对话 · 含缓存</strong>'+pages+'</div>'+list;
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
 const picker='<div class="ah-stem rv-picker"><select data-report aria-label="选择复盘对话">'+option('','所有最近对话')+
  group('已有逐轮报告',records.map(([k,r])=>option(k,r.title)))+
  group('其他最近对话',others.map(r=>option(r.id,r.title+' · '+when(r.updated))))+'</select>'+
  (id&&data.live&&data.recent.some(x=>x.id===id)?chatbtn('analyze',{id},'重新读取用量'):'')+'</div>';
 if(!id)return picker+'<div data-recent-usage></div>';
 const report=data.reports[id],indexTotal=review.cache?.indexOnly[id];
 if(!report)return picker+(indexTotal==null?empty('暂时没有可核对的用量。'):'<section class="ah-card"><strong>本机索引总量</strong>'+
    totalVolume(indexTotal)+meta('只有总量，无法核对逐轮明细。')+route(id,'回原对话')+'</section>');
 const value=chatUsage(report);
 const summary=value?totalVolume(value.total)+volumeCells(value.inputs,value.output,value.cached):empty('累计记录不完整。');
 return picker+'<section class="ah-card"><div class="rv-top"><strong>'+esc(report.title)+'</strong>'+route(id,'回原对话')+'</div>'+
  (report.asof?meta('历史快照 · '+when(report.asof)):'')+summary+
  '<details><summary>模型配置与记录 · '+num(report.turns)+' 轮</summary>'+
  (report.models||[]).map(m=>info([m.model||'未注明模型',m.effort].filter(Boolean).join(' · '),m.turns+' 轮')).join('')+
  meta('记录的是对话配置，无法据此确认后台实际模型。')+(report.warnings||[]).map(warning).join('')+'</details></section>'+chart(report);
}
function modelView(){
 const live=data.live&&data.recent.length;
 if(!live){
  review.tab='chat';
  if(!state.report)state.report=Object.keys(data.reports)[0]||'';
  return state.report?chatReview():empty('暂无模型记录。请打开本地交互版。');
 }
 return reviewTabs()+(review.tab==='topic'?topicReview():review.tab==='chat'?chatReview():
   '<section class="ah-card" data-recent-usage></section>');
}
async function loadReview(refresh=false){
 const box=el.querySelector('[data-recent-usage]');
 if(!box)return;
 const snapshot=data;
 box.setAttribute('aria-busy','true');
 try{
  if(refresh)review.cache=null;
  if(!review.cache){
   box.innerHTML=meta('正在读取本机累计用量…');
   const r=await request('recent_usage','recent');
   if(data!==snapshot||!box.isConnected)return;
   review.cache=r;
  }
  if(box.isConnected)box.innerHTML=review.tab==='chat'?usageList(review.cache):totalsPanel(review.cache);
 }catch{box.innerHTML=meta('暂时无法核对总量，请刷新看板后重试。')+btn('review-refresh','重试')}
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
 const options=[['fresh','未缓存输入 + 输出'],['all','全部 Token，含缓存'],['out','仅输出 Token']];
 let out='<section class="ah-card"><div class="ah-strip"><strong>每轮 Token 中位数</strong><select data-unit aria-label="用量口径">'+options.map(([id,name])=>'<option value="'+id+'" '+((state.metric||'fresh')===id?'selected':'')+'>'+name+'</option>').join('')+'</select></div>';
 const models=[...new Set(rows.map(r=>r.model))],buckets=[];
 for(const model of models){
  const group=rows.filter(r=>r.model===model);
  for(const effort of [...new Set(group.map(t=>t.effort))].sort((a,b)=>order.indexOf(a)-order.indexOf(b))){
   const segment=group.filter(t=>t.effort===effort&&Number.isFinite(cost(t)));
   if(segment.length)buckets.push({model,effort,n:segment.length,value:typical(segment)});
  }
 }
 const max=Math.max(1,...buckets.map(b=>b.value)),used=buckets.reduce((a,b)=>a+b.n,0);
 out+='<div class="ah-mini">'+esc(models.length===1?(models[0]||'模型未知'):'按模型和档位分组')+' · '+used+' / '+t.turns+' 轮有可比读数</div>';
 for(const b of buckets){
  out+='<div class="ah-scale"><span>'+esc((models.length>1?(b.model||'未知')+' · ':'')+(b.effort||'未知'))+' <small class="ah-small">'+b.n+' 轮</small></span><div class="ah-track"><div style="width:'+(100*b.value/max)+'%"></div></div><span>'+num(b.value)+'</span></div>';
 }
 out+=meta('只纳入有用量的已结束轮次。各轮任务不同，消耗差异不能直接解释为节省比例。');
 return out+'</section>';
}
