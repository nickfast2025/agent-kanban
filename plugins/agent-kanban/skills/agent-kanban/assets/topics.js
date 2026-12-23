/*LOCAL_ONLY*/
const topicUI={open:'',adding:false,preview:null};
function topicText(p){
 const r=data.reports[p.thread],a=p.indexes[0],b=p.indexes.at(-1);
 const range=b-a+1===p.indexes.length?turnText(a,b):'第 '+p.indexes.join('、')+' 轮';
 const labels=[...new Set(p.indexes.map(i=>r.activities?.[i]).filter(Boolean))];
 return r.title+' · '+range+(labels.length?' · '+labels.slice(0,3).join('、'):'');
}
function topicFeedback(t){
 const f=t.feedback;
 if(!data.live||!f?.model||!f.effort)return '';
 const choices=Object.entries(effortFeel).map(([key,label])=>btn('topic-feel',label,'','data-value="'+key+'"'+tmSelected(f.vote===key))).join('');
 return '<div class="ew-feel" role="group" aria-label="卡片档位反馈" data-feedback-key="'+esc(f.key)+'">'+
  '<span>这次用 '+esc(modelTitle(f.model))+' · '+esc(f.effort)+'，下次呢？</span>'+choices+
  (f.vote?btn('topic-feel','撤销','ah-link','data-value="clear"'):'')+'</div>';
}
function topicDetails(t){
 const card=data.board.find(c=>c.key===t.key);
 const base=[card?.done,card?.next?'下一步建议　'+card.next:''].filter(Boolean);
 return '<article class="ew-card"><div class="ew-head"><strong>'+esc(t.name)+'</strong>'+
  btn('topic-add','＋ 关联片段','ah-go')+'</div>'+base.map(meta).join('')+storyPanel(card||t)+topicUsageDetail(t.key)+
  (t.suggestions?.length?'<aside class="tp-hints"><strong>这些片段也提到了 '+esc(t.name.split(' · ')[0])+'，是同一件事吗？</strong>'+
   t.suggestions.map((p,i)=>'<div class="tp-part"><span>'+esc(topicText(p))+'</span><div class="ah-cta">'+route(p.thread,'核对')+btn('topic-accept','确认并入','','data-index="'+i+'"')+'</div></div>').join('')+'</aside>':'')+
  '</article>';
}
function topicPicker(t){
 const pv=topicUI.preview;
 const ids=pv?[pv.thread]:Object.keys(data.reports).filter(k=>data.checkup[k]?.length);
 const report=id=>pv?pv.preview:data.reports[id];
 if(!ids.length)return btn('library-source','选择来源对话','','data-value="'+esc(t?.key)+'"')+btn('topic-cancel','取消');
 if(t)ids.sort((a,b)=>Number(t.parts.some(p=>p.thread===a))-Number(t.parts.some(p=>p.thread===b)));
 return '<section class="ew-card tp-editor"><div class="ew-head"><strong>从对话拆出片段</strong>'+btn('topic-cancel','取消')+'</div>'+
  '<label>来自哪条对话<select data-tp-source class="ah-input">'+ids.map(id=>'<option value="'+esc(id)+'">'+esc(report(id).title)+'</option>').join('')+'</select></label>'+
  (pv?'':btn('library-source','从其他对话选择','','data-value="'+esc(t?.key)+'"'))+
  '<div data-tp-list>'+topicRanges(ids[0])+'</div>'+
  '<label>归入哪个主题<select data-tp-dest class="ah-input"><option value="new">新建主题</option>'+
  data.topics.map(g=>'<option value="'+esc(g.key)+'" '+(t===g?'selected':'')+'>并入已有主题 · '+esc(g.name)+'</option>').join('')+'</select></label>'+
  '<input data-tp-name class="ah-input" aria-label="新主题名称" placeholder="给主题起个名字" maxlength="24" '+(t?'hidden':'')+'>'+
  '<div class="ah-cta">'+btn('topic-save','确认关联','ah-go')+small('仅保存主题名和轮次引用，不添加整条对话。')+'</div></section>';
}
function topicRanges(id){
 const r=topicUI.preview?.preview||data.reports[id],ranges=[];
 for(const row of r.timeline.filter(x=>x.status==='completed')){
  const i=row.index,label=[r.topicHints?.[i],r.activities?.[i]].filter(Boolean).join(' · '),last=ranges.at(-1);
  if(label&&last?.label===label&&last.b+1===i&&i-last.a<100)last.b=i;
  else ranges.push({label,a:i,b:i});
 }
 const opts=ranges.reverse().map(x=>'<option value="'+x.a+','+x.b+'">'+esc((x.label||'未识别主题')+' · '+turnText(x.a,x.b))+'</option>');
 return '<label>哪一段<select data-tp-range class="ah-input"><option value="">请选择对话片段</option>'+opts.join('')+'<option value="manual">手动指定轮次</option></select></label>'+
  '<div class="tp-bounds" hidden><label>起始轮<input type="number" min="1" class="ah-input"></label><label>结束轮<input type="number" min="1" class="ah-input"></label></div>';
}
function topicsView(){
 const list=data.topics||[],t=list.find(x=>x.key===topicUI.open);
 const top=bar(t?'主题详情':'按主题看',t?btn('topic-list',state.topicFrom?'返回':'返回主题'):back());
 if(topicUI.adding)return top+topicPicker(t);
 if(t)return top+'<div class="ew" data-lane="topic">'+topicDetails(t)+'</div>';
 return top+'<div class="ew"><div class="ew-head">'+small('同一主题可关联多条对话，原窗口不变。')+btn('topic-add','＋ 拆出片段','ah-go')+'</div>'+
  (list.map(g=>{
   const card=data.board.find(c=>c.key===g.key);
   return '<button class="ew-card tp-entry" data-lane="topic" type="button" data-op="topic-open" data-value="'+esc(g.key)+'"><span class="ew-head"><strong>'+esc(g.name)+'</strong>'+
    small(sourceLabel(g.key)+(g.count?' · '+g.count+' 轮':'')+'  ›')+'</span>'+small(card?.done||g.parts.map(topicText).at(-1)||'待关联')+
    storyHint(card||g,true)+(g.suggestions?.length?'<span class="ah-star">发现相关片段，待你确认</span>':'')+'</button>';
  }).join('')||meta('从一段已完成的对话开始，创建第一个主题。'))+
  meta('只统计进度依据和已关联的轮次。同一主题内去重，多个主题间可能重叠。更多来源可从「找对话」手动选择。')+'</div>';
}
el.addEventListener('change',e=>{
 const t=e.target,box=t.closest('.tp-editor');
 if(!box)return;
 if(t.matches('[data-tp-source]'))box.querySelector('[data-tp-list]').innerHTML=topicRanges(t.value);
 if(t.matches('[data-tp-range]'))box.querySelector('.tp-bounds').hidden=t.value!=='manual';
 if(t.matches('[data-tp-dest]'))box.querySelector('[data-tp-name]').hidden=t.value!=='new';
});
async function topicAction(op,b){
 if(op==='topic-feel'){
  const box=b.closest('[data-gear]'),row=b.closest('[data-feedback-key]');
  const t=feedbackCard(box.dataset.gear);
  if(!t?.feedback||row.dataset.feedbackKey!==t.feedback.key){notice('话题档位已更新，请刷新看板。');return}
  const value=b.dataset.value;
  if(value===t.feedback.vote)return;
  if(!await write('effort_vote',t.feedback.key,value))return;
  const current=feedbackCard(t.key),card=data.board.find(c=>c.key===t.key);
  if(!box.isConnected||!current)return;
  box.outerHTML=storyGear(card||current);
  notice(value==='clear'?'已撤销，恢复自动建议。':'已更新这张卡的建议，模型配置未改变。');
  return;
 }
 if(op==='topic-list'){
  if(topicUI.preview){state={...state,view:'recent'};topicUI.preview=null}
  else if(state.topicFrom){state={...state,view:state.topicFrom,topicFrom:''}}
  topicUI.open='';topicUI.adding=false;
 }
 if(op==='topic-open'){
  Object.assign(topicUI,{open:b.dataset.value,adding:false,preview:null});
  if(state.view!=='topics')state={...state,topicFrom:state.view,view:'topics'};
 }
 if(op==='topic-add'){
  topicUI.preview=null;
  topicUI.adding=true;
 }
 if(op==='topic-cancel'){
  if(topicUI.preview){state={...state,view:'recent'};topicUI.preview=null}
  topicUI.adding=false;
 }
 if(op==='topic-accept'){
  const t=data.topics.find(g=>g.key===topicUI.open),p=t?.suggestions[Number(b.dataset.index)];
  if(!p||!await write('topic_add',t.key,{thread:p.thread,first:p.indexes[0],last:p.indexes[0]}))return;
  notice('已关联。原对话保持不变。');
 }
 if(op==='topic-save'){
  const box=b.closest('.tp-editor'),val=k=>box.querySelector('[data-tp-'+k+']').value;
  const choice=val('range');
  if(!choice){notice('请先选择要关联的片段。');return}
  const [first,last]=choice==='manual'?[...box.querySelectorAll('input[type="number"]')].map(i=>Number(i.value)):choice.split(',').map(Number);
  if(!await write('topic_add',val('dest'),{thread:val('source'),first,last,name:val('name').trim()}))return;
  topicUI.adding=false;topicUI.preview=null;state.targetTopic='';
 }
 render();
 if(op==='topic-save')notice('已关联。原对话保持不变。');
}
/*END_LOCAL*/
