// Independent of next-turn advice. A point is an observed configuration, not proof of routing.
const shiftPanel=(()=>{
 const pageSize=5;
 const palettes=['var(--ah-forest)','var(--ah-info)','var(--ah-mid)','light-dark(#8552ac,#d2aff1)'];
 const reasons=()=>({quota:tr('额度限制','Quota limit'),difficulty:tr('任务难度','Task difficulty'),other:tr('其他','Other')});
 const tokenText=(v,key)=>v[key]==null?'—':num(v[key])+(v.missing?' *':'');
 const choice=(id,text,current)=>'<option value="'+esc(id)+'"'+(id===current?' selected':'')+'>'+esc(text)+'</option>';
 const levelName=p=>p.known?p.model+' · '+p.effort:tr('配置不详','Unknown setting');
 function scopeOf(key){
  if(key==='all')return {topic:{parts:Object.entries(data.reports).map(([thread,r])=>({thread,indexes:(r.timeline||[]).map(t=>t.index)}))},all:true};
  if(key.startsWith('chat:'))return {thread:key.slice(5)};
  return {topic:data.topics?.find(t=>t.key===key)};
 }
 function picker(key){
  const group=(name,rows)=>rows.length?'<optgroup label="'+name+'">'+rows.join('')+'</optgroup>':'';
  return '<select data-shift-filter aria-label="'+tr('换挡轨迹范围','Shift history scope')+'">'+
   choice('all',tr('已读取的全部对话','All loaded chats'),key)+
   group(tr('按主题','Topics'),(data.topics||[]).map(t=>choice(t.key,t.name,key)))+
   group(tr('按对话','Chats'),Object.entries(data.reports).map(([id,r])=>choice('chat:'+id,r.title,key)))+'</select>';
 }
 function describe(p){
  const r=data.reports[p.thread];
  return [r?.examples?.[p.index]?.topic||r?.topicHints?.[p.index],p.task&&uiText(p.task)].filter(Boolean).join(' · ');
 }
 function reasonFor(p){
  return data.shiftReasons?.find(r=>r.thread===p.thread&&r.index===p.index&&r.model===p.model&&r.effort===p.effort&&
   (r.ended_at||'')===(p.ended_at||''))?.reason||'';
 }
 function reasonControl(stage,i){
  if(!stage.changed)return '';
  const reason=reasonFor(stage.first);
  if(!data.live)return esc(reasons()[reason]||'');
  return '<select data-shift-reason="'+i+'" aria-label="'+tr('第 '+(i+1)+' 段的换挡原因','Reason for change at stage '+(i+1))+'">'+
   choice('clear',reason?tr('清除标记','Clear reason'):tr('标记原因','Add reason'),reason||'clear')+
   Object.entries(reasons()).map(([value,label])=>choice(value,label,reason)).join('')+'</select>';
 }
 function graph(history,selected,colors,compact=false){
  const {points}=history,n=points.length;
  const levels=SHIFT_LEVELS.filter(v=>['low','medium','high','xhigh'].includes(v)||points.some(p=>p.known&&p.effort===v)).reverse();
  const x=i=>n===1?50:100*i/(n-1),y=p=>100*levels.indexOf(p.effort)/(levels.length-1);
  const grid=levels.map((v,i)=>'<div class="sh-grid" style="top:'+100*i/(levels.length-1)+'%"><span>'+v+'</span></div>').join('');
  const tickCount=Math.min(5,n),ticks=[];
  for(let i=0;i<tickCount;i++){
   const j=tickCount===1?0:Math.round((n-1)*i/(tickCount-1));
   const label=compact?pointLabel(points[j]):(points[j].task&&uiText(points[j].task));
   const task=n<=5&&label?' <em>'+esc(label)+'</em>':'';
   ticks.push('<span style="left:'+x(j)+'%">'+(j+1)+task+'</span>');
  }
  const paths=[],markers=[];
  let line='';
  points.forEach((p,i)=>{
   if(!p.known){
    if(n<=100)markers.push('<i class="sh-gap" style="left:'+x(i)+'%">×</i>');
    return;
   }
   if(!p.breakBefore){
    const prev=points[i-1];
    if(!line)line='M'+x(i-1)+' '+y(prev);
    line+='L'+x(i)+' '+y(p);
    if(points[i+1]?.breakBefore!==false||points[i+1]?.model!==p.model){
     paths.push('<path d="'+line+'" stroke="'+colors.get(p.model)+'" vector-effect="non-scaling-stroke"/>');
     line='';
    }
   }
   if(n<=45||i===selected||p.breakBefore||points[i+1]?.breakBefore||points[i-1]?.model!==p.model){
    const changedModel=!p.breakBefore&&points[i-1]?.model!==p.model;
    markers.push('<i class="sh-mark'+(i===selected?' picked':'')+(changedModel?' different':'')+'" style="left:'+x(i)+'%;top:'+y(p)+'%;color:'+colors.get(p.model)+'"></i>');
   }
  });
  const pick=points[selected];
  const label=[turnText(pick.index,pick.index),pick.title,describe(pick),levelName(pick)].filter(Boolean).join(' · ');
  return '<div class="sh-graph"><div class="sh-plot" style="height:'+((levels.length-1)*32)+'px">'+grid+
   '<svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" fill="none" stroke-width="2.6" stroke-linejoin="round">'+paths.join('')+'</svg>'+
   '<div class="sh-guide" style="left:'+x(selected)+'%"></div>'+markers.join('')+
   '<div class="sh-ticks">'+ticks.join('')+'</div>'+
   '<div tabindex="0" role="slider" data-shift-plot aria-label="'+tr('选一轮查看任务，方向键切换','Select a turn with the arrow keys')+
   '" aria-valuemin="1" aria-valuemax="'+n+'" aria-valuenow="'+(selected+1)+'" aria-valuetext="'+esc(label)+'"></div></div></div>';
 }
 function stageText(s){
  const a=s.first,b=s.last;
  if(s.points.every(p=>p.thread===a.thread)&&b.index-a.index+1===s.points.length)return turnText(a.index,b.index);
  return usageTurns(s.points.length)+' · '+usageChats(new Set(s.points.map(p=>p.thread)).size);
 }
 function table(h,stage,unit,colors,compact=false){
  const rows=h.stages,start=Math.floor(stage/pageSize)*pageSize;
  const pager=rows.length<=pageSize?'':'<div class="sh-pages">'+btn('shift-to',ico('left'),'','data-offset="'+(start-1)+'" aria-label="'+tr('上一组阶段','Previous stages')+'"'+(start?'':' disabled'))+
   (1+Math.floor(stage/pageSize))+' / '+Math.ceil(rows.length/pageSize)+
   btn('shift-to',ico('right'),'','data-offset="'+(start+pageSize)+'" aria-label="'+tr('下一组阶段','Next stages')+'"'+(start+pageSize<rows.length?'':' disabled'))+'</div>';
  const crossChat=new Set(h.points.map(p=>p.thread)).size>1;
  const list=rows.slice(start,start+pageSize).map((s,j)=>{
   const i=start+j,prev=rows[i-1];
   const tasks=[...new Set(s.points.map(p=>p.task?uiText(p.task):describe(p)).filter(Boolean))];
   const source=crossChat&&s.points.every(p=>p.thread===s.first.thread)?s.first.title:'';
   const action=!s.known?tr('缺少配置','Unknown'):!s.changed?(i?tr('重新记录','Resumed'):tr('起始','Start')):
    prev.model!==s.model?tr('换模型','Model change'):SHIFT_LEVELS.indexOf(s.effort)>SHIFT_LEVELS.indexOf(prev.effort)?tr('↑ 升档','↑ Up'):tr('↓ 降档','↓ Down');
   const label=s.known?levelName(s):s.first.turn?.status==='aborted'?tr('中断','Interrupted'):s.first.turn?.status==='open'?tr('进行中','In progress'):tr('未知','Unknown');
   return '<div class="sh-row'+(i===stage?' sh-on':'')+'"><button type="button" data-op="shift-to" data-offset="'+i+'"'+tmSelected(i===stage)+'>'+
    '<span><b style="color:'+(colors.get(s.model)||'var(--ah-sub)')+'">'+(i+1)+'　'+action+'</b>　'+esc(label)+'</span>'+
    '<small>'+esc([source,stageText(s),tasks.slice(0,2).join(' / ')].filter(Boolean).join(' · '))+(tasks.length>2?' …':'')+'</small>'+
    '<strong>'+tokenText(s,unit)+'</strong></button>'+(compact?'':reasonControl(s,i))+'</div>';
  }).join('');
  const s=rows[stage];
  return '<div class="sh-head"><strong>'+tr('阶段用量','Usage by stage')+'</strong>'+pager+
   '<span>'+tr('合计 ','Total ')+tokenText(h,unit)+' Token</span></div>'+list+
   '<div class="sh-breakdown">'+esc(tr('第 '+(stage+1)+' 段','Stage '+(stage+1)))+' · '+(s.count?
    tr('未缓存输入 '+num(s.inputs)+'　输出 '+num(s.output)+'　缓存 '+num(s.cached),
       'Uncached input '+num(s.inputs)+' · Output '+num(s.output)+' · Cache '+num(s.cached)):tr('暂无完整读数','No complete readings'))+'</div>';
 }
 function pointLabel(p){
  return data.reports[p.thread]?.examples?.[p.index]?.phase||uiText(p.task)||p.title;
 }
 function liteBody(h,selected,colors,legend,gap){
  const r=shiftResults(h,data.checkup),p=h.points[selected];
  const stat=(title,n)=>'<div><small>'+title+'</small><b>'+n+'</b></div>';
  const stats=stat(tr('已结束的对话轮次','Completed turns'),r.completed)+
   stat(tr('降档次数','Decreases'),r.down)+stat(tr('降后重新升档','Raised again'),r.back)+
   stat(tr('总 Token · 含缓存','Tokens incl. cache'),tokenText(h,'total'));
  const outcomes=r.assessed?tr('降档后一次完成 '+r.first+' 次（已评价 '+r.assessed+' 次）。',
   'First-pass successes after lowering effort · '+r.first+' of '+r.assessed+' rated.'):
   r.down?tr('降档后的首轮还没有结果评价。','No outcome ratings yet for the first turn after a decrease.'):'';
  const source=[p.title!==pointLabel(p)&&p.title,turnText(p.index,p.index),p.ended_at&&when(p.ended_at)].filter(Boolean).join(' · ');
  const picked='<div class="sh-pick" aria-live="polite"><div><strong>'+esc(pointLabel(p))+'</strong> · '+esc(levelName(p))+'</div>'+
   '<b>'+tokenText(p,'total')+' Token</b><small>'+esc(source)+'</small></div>';
  const details=tr('连续使用同一模型和档位算一个阶段。只统计同一模型降档后首次调高的次数。跨窗口的档位变化不代表返工，对话结束也不代表任务验收成功。',
   'Consecutive turns at the same model and level form one stage. Raised again counts the first increase after a decrease on the same model. Changes across chats do not imply rework. Completed turns do not prove success.');
  return '<div class="sh-head"><strong class="sh-title">'+tr('换挡历史','Effort history')+'</strong><div class="sh-line">'+legend+'</div></div>'+
   '<div class="lt-stats">'+stats+'</div>'+
   (colors.size?graph(h,selected,colors,true)+picked:meta(tr('档位记录不足，暂时无法绘图。','No effort levels to plot yet.')))+
   '<div class="sh-caption">'+esc(outcomes+' '+gap+' '+(colors.size?tr('点折线看每一轮。','Select a point to see its turn.'):'')+
   (h.missing?tr(' * 有 '+h.missing+' 轮缺少用量，未计入。',' * Missing usage excluded for '+h.missing+' turns.'):'') )+'</div>'+
   '<details class="sh-explain"><summary>'+tr('分阶段看用量','Usage by stage')+'</summary>'+
   table(h,p.stage,'total',colors,true)+meta(details)+'</details>';
 }
 function body(key,selectable,unit,h,selected,compact){
  const {points,switches,unordered}=h;
  const scope=selectable?picker(key):'';
  const heading='<div class="sh-head"><strong class="sh-title">'+tr('换挡轨迹','Shift history')+'</strong>'+scope;
  if(!points.length)return heading+'</div>'+meta(tr('还没有逐轮记录。到「按对话」选择窗口，读取用量后再看。','No turn history yet. Open By chat and load a chat to see its history.'));
  const p=points[selected],colors=new Map();
  for(const q of points)if(q.known&&!colors.has(q.model))colors.set(q.model,palettes[colors.size%palettes.length]);
  const legend=Array.from(colors,([model,color])=>'<span><i style="background:'+color+'"></i>'+esc(model)+'</span>').join('');
  const unitPicker='<select data-shift-unit aria-label="'+tr('阶段统计口径','Stage totals')+'">'+
   choice('total',tr('含缓存','Include cache'),unit)+choice('fresh',tr('不含缓存','Exclude cache'),unit)+'</select>';
  const grouped=points.some(q=>q.isolatedGroup);
  const description=grouped?tr('部分时间缺失或乱序，改按窗口分组。','Some times are missing or out of sequence. Turns are grouped by chat.'):
   key==='all'?tr('已读取的轮次按结束时间排列。','Loaded turns in order of completion.'):
   key.startsWith('chat:')?tr('按窗口内轮次排列。','In chat order.'):tr('只看该主题已关联的轮次。','Linked turns in this topic only.');
  const gap=grouped?'':points.some(q=>q.untimed)?tr('没有结束时间的进行中和中断轮次单列在末尾。','Open and interrupted turns without an end time appear separately at the end.'):unordered?tr('部分时间缺失或重叠，顺序不明处断开。','Missing or tied times break the line.'):
   points.slice(1).some(q=>q.breakBefore)?tr('缺失、中断或配置不明处断开。','Interrupted or unknown turns break the line.'):'';
  if(compact)return liteBody(h,selected,colors,legend,grouped?description:gap);
  const totals=tr('配置变化 '+switches+' 次',switches+(switches===1?' change':' changes'));
  const note=tr('横轴为轮次顺序，点折线查看任务。','Points follow the selected turns. Select a point to inspect it.');
  const tasks=describe(p);
  const source=[p.title,turnText(p.index,p.index),p.ended_at&&when(p.ended_at)].filter(Boolean).join(' · ');
  const picked='<div class="sh-pick"><div><strong>'+esc(tasks||p.title||tr('任务未分类','Unclassified'))+'</strong>　'+esc(levelName(p))+
   '</div><b>'+tokenText(p,unit)+' Token</b><small>'+esc(source)+'</small></div>';
  return heading+unitPicker+'</div><div class="sh-line"><b>'+usageTurns(points.length)+' · '+totals+'</b>'+legend+'</div>'+
   (colors.size?graph(h,selected,colors)+picked:meta(tr('缺少可识别的推理档位，暂时无法绘图。','No known effort levels to plot.')))+
   '<div class="sh-caption">'+esc(description+' '+gap+' '+(colors.size?note:''))+'</div>'+
   table(h,p.stage,unit,colors)+
   (h.missing?meta(tr('* 有 '+h.missing+' 轮用量不完整，未计入合计。','* '+usageTurns(h.missing)+' with incomplete usage excluded.')):'')+
   '<details class="sh-explain"><summary>'+tr('阶段和换挡原因怎么算？','How are changes counted?')+'</summary>'+
   meta(tr('连续相同的模型和档位归为一段，切回原档另起一段。跨窗口的变化只表示配置不同，不能确定后台路由或换挡动机。原因由你标在新阶段第一轮，所有视图共用，不影响建议。','Consecutive turns with the same model and effort form a stage. Returning starts a new stage. A change across chats only reflects settings. It cannot prove routing or intent. Reasons are optional notes on the first turn of a new stage, shared across views. They do not change advice.'))+
   meta(tr('默认合计为未缓存输入、输出和缓存输入之和。阶段只统计有完整用量的已结束轮次，可能与窗口累计值不同。','Totals include uncached input, output and cached input by default. Only completed turns with full readings count, so chat totals can differ.'))+'</details>';
 }
 function renderPanel(key,selectable=false,unit='total',index,compact=false){
  const h=shiftHistory(data.reports,scopeOf(key));
  if(!selectable&&!h.points.length)return '';
  const lastTimed=h.points.findLastIndex(p=>!p.untimed);
  const selected=index??(lastTimed<0?h.points.length-1:lastTimed);
  return '<section class="sh-panel'+(compact?' lt-history':'')+'" data-shift="'+esc(key)+'" data-pick="'+selected+'" data-mode="'+unit+'">'+body(key,selectable,unit,h,selected,compact)+'</section>';
 }
 function redraw(box,key,unit,i,focus){
  const host=box.parentNode;
  const compact=box.classList.contains('lt-history'),expanded=compact&&box.querySelector('details[open]');
  box.outerHTML=renderPanel(key,!!box.querySelector('[data-shift-filter]'),unit,i,compact);
  if(expanded)host.querySelector('.lt-history details').open=true;
  if(focus)host.querySelector(focus)?.focus({preventScroll:true});
 }
 function jump(box,offset,focus){
  const key=box.dataset.shift,h=shiftHistory(data.reports,scopeOf(key));
  const i=Math.max(0,Math.min(h.points.length-1,offset(h)));
  if(Number.isInteger(i)&&i!==Number(box.dataset.pick))redraw(box,key,box.dataset.mode,i,focus);
 }
 el.addEventListener('click',e=>{
  const plot=e.target.closest('.sh-plot');
  if(!plot)return;
  const rect=plot.getBoundingClientRect();
  jump(plot.closest('[data-shift]'),h=>Math.round((e.clientX-rect.left)/rect.width*(h.points.length-1)),'[data-shift-plot]');
 });
 el.addEventListener('keydown',e=>{
  if(!e.target.matches('[data-shift-plot]'))return;
  const box=e.target.closest('[data-shift]'),i=Number(box.dataset.pick);
  const next={ArrowLeft:i-1,ArrowDown:i-1,ArrowRight:i+1,ArrowUp:i+1,Home:0,End:Infinity};
  if(!Object.hasOwn(next,e.key))return;
  e.preventDefault();jump(box,()=>next[e.key],'[data-shift-plot]');
 });
 el.addEventListener('change',async e=>{
  const t=e.target,box=t.closest('[data-shift]');
  if(!box)return;
  const {shift:key,mode,pick}=box.dataset;
  if(t.matches('[data-shift-filter]'))return redraw(box,t.value,mode,undefined,'[data-shift-filter]');
  if(t.matches('[data-shift-unit]'))return redraw(box,key,t.value,Number(pick),'[data-shift-unit]');
  if(!t.matches('[data-shift-reason]'))return;
  const stage=shiftHistory(data.reports,scopeOf(key)).stages[Number(t.dataset.shiftReason)];
  if(!stage?.changed)return;
  const p=stage.first;
  t.disabled=true;
  const ok=await write('shift_reason',p.thread,{index:p.index,model:p.model,effort:p.effort,ended_at:p.ended_at||'',reason:t.value});
  if(box.isConnected)redraw(box,key,mode,Number(pick),'[data-shift-reason="'+t.dataset.shiftReason+'"]');
  if(ok)notice(data.demo?tr('已更新模拟标记，刷新后还原。','Demo updated until reload.'):tr('已更新本机标记。','Local note updated.'));
 });
 return {render:renderPanel,lite:key=>renderPanel(key,false,'total',undefined,true),action:(_,b)=>{
  const i=Number(b.dataset.offset);
  jump(b.closest('[data-shift]'),h=>h.points.indexOf(h.stages[i].first),'button[data-offset="'+i+'"][aria-pressed]');
 }};
})();
