// Draft text stays in the input. Matching never saves, submits, or changes a preference.
// Match only task types enabled by the local board. Keep Unicode word boundaries
// around English acronyms so “project” and “prepare” never count as PR requests.
const englishIntents={
 '周报整理':/\b(?:weekly\s+(?:report|update|recap|summary|roundup)|(?:this|last|next)\s+week(?:['’]s)?\s+(?:report|update|summary|recap)|(?:recap|summari[sz]e)\s+(?:this|last)\s+week)\b/,
 'PR刷新':/\b(?:refresh|check|update|review|follow up on)\b.{0,40}\b(?:pr|pull request)\b|\b(?:pr|pull request)\s*(?:#?\d+\s*)?(?:status|checks|progress|updates?|comments?)\b/,
 '备份':/\b(?:back\s?up|backup)\b/,
 '调试':/\b(?:debug|troubleshoot|fix (?:a |this |the )?(?:bug|error|crash))\b/,
 '开发':/\b(?:add|implement|build) (?:a |the )?(?:new )?feature\b/,
 '资料整理':/\b(?:organi[sz]e|summari[sz]e) (?:the |these )?(?:materials|documents|notes)\b/,
 '评测':/\b(?:benchmark|performance test)\b/,
 '方案分析':/\b(?:compare|analy[sz]e) (?:the |these )?(?:plans|options|approaches)\b/
};
const weeklyKind=kind=>kind==='周报整理'||/^weekly\s+(?:report|update|recap|summary)$/i.test(kind);
function intentMatches(value,rules){
 const words=value.normalize('NFKC').toLowerCase();
 const text=words.replace(/[\s，。！？、,!?：:；;“”‘’「」#]/gu,'');
 if(!text||!rules||new RegExp(rules.skip,'u').test(text))return [];
 if(/\b(?:do not|don['’]t|no weekly report|skip|stop|cancel|ignore|how (?:do|can|to)|what is|weekly report (?:template|feature)|confirmed task)\b/.test(words))return [];
 return rules.entries.filter(r=>{
  const kind=weeklyKind(r.kind)?'周报整理':r.kind;
  if(Object.hasOwn(englishIntents,kind)&&englishIntents[kind].test(words))return true;
  if(kind==='周报整理'&&kind!==r.kind&&/周报(?!错|价|警|名|销|税|表单)|本周小结/.test(text))return true;
  if(r.pattern)return new RegExp(r.pattern,'u').test(text);
  return r.terms.some(word=>word==='pr'?/(?:^|[^a-z])pr(?:[^a-z]|$)/.test(words):word.length===1?word===text:text.includes(word));
 }).map(r=>r.kind);
}
const intentKinds=()=>[...new Set([...Object.keys(data.strategies||{}),...reviewKinds])];
const intentLabel=k=>{
 if(!isEnglish())return k==='PR刷新'?'PR 刷新':k;
 const names={'PR刷新':'PR status','调试':'Debugging','开发':'Development','备份':'Backup',
  '资料整理':'Organizing materials','评测':'Evaluation','方案分析':'Comparing options','其他':'Other','周报整理':'Weekly report'};
 return Object.hasOwn(names,k)?names[k]:k;
};
const intentResult=box=>box.querySelector('[data-intent-result]');
const intentTitle=box=>box.querySelector('[data-intent-title]');
const intentSample=()=>intentKinds().some(weeklyKind)?tr('周报弄一下','Prepare my weekly report'):tr('刷新一下 PR','Check PR status');
function intentBox(){
 return '<section class="it-quick" data-intent-box data-intent-quick>'+
  '<div class="it-row"><strong>'+ico('spark')+' '+tr('意思澄清','Clarify')+'</strong><span class="it-note">'+tr('本机识别 · 不会自动发送','Processed locally · Nothing sent')+'</span></div>'+
  '<div class="it-row"><input class="ah-input" data-intent-title maxlength="120" autocomplete="off" aria-label="'+tr('意思澄清','Clarify')+'" placeholder="'+tr('试试「','Try “')+esc(intentSample())+tr('」','”')+'">'+
  btn('intent-example',tr('试用示例','Try example'))+'</div><div data-intent-result aria-live="polite"></div></section>';
}
function intentExample(box){
 if(!box)return;
 const input=intentTitle(box);
 input.value=intentSample();
 intentPreview(input,true);
}
function intentClear(box){
 intentResult(box).replaceChildren();
 const example=box.querySelector('[data-op="intent-reset"]');
 if(example&&!intentTitle(box).value){
  example.dataset.op='intent-example';example.textContent=tr('试用示例','Try example');
 }
}
function intentPreview(input,example=false){
 const box=input.closest('[data-intent-box]'),result=intentResult(box);
 intentClear(box);
 if(!input.value.trim())return;
 const reset=box.querySelector('[data-op="intent-example"]');
 if(reset){reset.dataset.op='intent-reset';reset.textContent=tr('清空','Clear')}
 const hits=intentMatches(input.value,data.intentRules);
 if(!hits.length){
  result.innerHTML='<div class="it-row it-muted">'+small(tr('还没看懂，能补充一下想做什么吗？','Could you add a little more detail?'))+btn('intent-adjust',tr('补充要求','Add details'))+'</div>';
  return;
 }
 if(hits.length>1){
  result.innerHTML='<div class="it-card" data-intent-pending><strong>'+tr('可能涉及多个任务，这次先做哪一项？','Which task would you like to do first?')+'</strong>'+
   '<div class="it-actions">'+hits.map(k=>btn('intent-pick',esc(intentLabel(k)),'','data-kind="'+esc(k)+'"')).join('')+
   btn('intent-adjust',tr('其他类型','Other task'))+btn('intent-ignore',tr('忽略','Dismiss'))+'</div></div>';
  return;
 }
 intentOffer(box,hits[0],{example});
}
// Keep the confirmed wording separate from model and effort advice.
function weeklyScope(title){
 if(/只(?:需|要|用)?(?:做)?(?:排版|改格式)|排个版|套模板|\b(?:only (?:re)?format|(?:re)?format(?:ting)? only)\b/i.test(title))
  return 'Only reformat the weekly report. Keep all content and data.';
 if(/只(?:需|要|用)?润色|\b(?:only (?:polish|edit)|polish only)\b/i.test(title))
  return 'Polish the wording only. Preserve meaning and figures.';
 if(/只(?:写|要|列|汇总|整理)|仅(?:写|列|汇总|整理)|不含|不写|不列|不加|不提|不包括|\b(?:only|without|exclude|omit)\b/i.test(title))
  return 'Include only the requested sections of the weekly report.';
 const period=/上上周|week before last/i.test(title)?'Week before last':/上周|上个?星期|上礼拜|\blast week\b/i.test(title)?'Last week':
  /下周的?周报|\bnext week[’']?s? (?:report|summary)\b/i.test(title)?'Next week':
  /第.{1,4}周|上个月|过去|最近|\d[月日号]|上两周|上几周|本月|\b(?:past|recent|week \d+|last month)\b/i.test(title)?'Given period':'This week';
 const group=/按项目|跨.{0,5}项目|多个项目|分项目|\b(?:by|per|each|across) project/i.test(title);
 const check=/核对|核实|对账|交叉验证|\b(?:verify|double.check|cross.check|check figures)\b/i.test(title);
 return period+(group?' by project':'')+' · done, risks, plans'+(check?' · verify data':'');
}
function requestedScope(title,kind){
 if(!weeklyKind(kind))return scopeSuggestions({task:title},kind)[0];
 if(isEnglish())return weeklyScope(title);
 const t=title.replace(/\s/g,'');
 if(/只(?:需|要|用)?(?:做)?(?:排版|改格式)|排个版|套模板/.test(t))return '只调整周报排版，保留原文和数据';
 if(/只(?:需|要|用)?润色/.test(t))return '只润色周报措辞，保留原意和数据';
 if(/只(?:写|要|列|汇总|整理)|仅(?:写|列|汇总|整理)|不含|不写|不列|不加|不提|不包括/.test(t))
  return '只按你指定的范围整理周报，不补充其他栏目';
 const period=/上上周/.test(t)?'上上周':/上周|上个?星期|上礼拜/.test(t)?'上周':
  /下周的?周报/.test(t)?'下周':/第.{1,4}周|上个月|过去|最近|\d[月日号]|上两周|上几周|本月/.test(t)?'指定时段的':'本周';
 const group=/按项目|跨.{0,5}项目|多个项目|分项目/.test(t)?'按项目分别':'';
 const check=/核对|核实|对账|交叉验证/.test(t)?'，核实关键数据并标出疑点':'';
 return group+'整理'+period+'周报，分为已完成的事、遇到的问题和下周计划'+check;
}
function intentQuestion(kind,scope){
 if(isEnglish()){
  if(weeklyKind(kind)&&scope==='This week · done, risks, plans')
   return 'Should this week’s report cover completed work, blockers and next week’s plans?';
  return 'Does this match what you need? '+intentLabel(kind)+' · '+scope;
 }
 if(weeklyKind(kind)){
  const parts=/^整理(本周|上周|上上周|下周)周报，分为已完成的事、遇到的问题和下周计划$/.exec(scope);
  if(parts)return parts[1]+'周报按「已完成的事、遇到的问题、下周计划」三项来写，可以吗？';
  return scope.replace(/[。？?]+$/,'')+'，可以吗？';
 }
 return '这次是要'+intentLabel(kind)+'，'+scope.replace(/[。？?]+$/,'')+'，对吗？';
}
function intentOffer(box,kind,{example=false,editing=false,scope=requestedScope(intentTitle(box).value.trim(),kind)}={}){
 const result=intentResult(box);
 const editor='<label>'+tr('这次想怎么做？','What should this task cover?')+'<input class="ah-input" data-intent-scope maxlength="64" autocomplete="off" value="'+esc(scope)+'"></label>';
 result.innerHTML='<div class="it-card" data-intent-pending data-kind="'+esc(kind)+'">'+
  (editing?editor:'<div class="it-question">'+(example?'<span>'+tr('示例','Example')+'</span>':'')+esc(intentQuestion(kind,scope))+'</div>')+
  '<div class="it-actions">'+btn('intent-accept',editing?tr('确认修改','Confirm changes'):tr('对，就这样','Yes, that’s right'),'ah-go')+
  (editing?btn('intent-ignore',tr('取消','Cancel')):btn('intent-adjust',tr('改一下','Edit')))+'</div></div>';
 result.querySelector('[data-intent-pending]').scope=scope;
}
function intentDraft(title,kind,scope=requestedScope(title,kind)){
 if(isEnglish())return 'Confirmed task · '+intentLabel(kind)+'\nOriginal request · '+title+'\nFollow this scope · '+scope;
 return '已确认任务「'+intentLabel(kind)+'」。\n原始要求是「'+title+'」。\n以这次确认的要求为准「'+scope+'」。';
}
function intentAdopt(box,kind,scope){
 const result=intentResult(box),title=intentTitle(box).value.trim();
 if(!title||!intentKinds().includes(kind)||!scope)return;
 result.innerHTML='<div class="it-card" data-it-confirmed data-kind="'+esc(kind)+'">'+
  '<div class="it-label">'+tr('✓ 已确认 · ','✓ Confirmed · ')+esc(intentLabel(kind))+'</div>'+
  '<div class="it-question" data-it-scope>'+esc(scope)+'</div>'+
  '<div class="it-actions">'+btn('intent-copy',tr('复制要求','Copy request'),'ah-go')+btn('intent-adjust',tr('改一下','Edit'))+
  (data.demo?'':btn('intent-open',tr('记到多工具','Add to Tools'),'ah-link'))+'</div></div>';
 result.querySelector('[data-it-confirmed]').scope=scope;
}
// Preserve confirmed text and any edits across a language change. A pending
// suggestion can be regenerated in the new language without changing the input.
function snapshotIntent(){
 const box=el.querySelector('[data-intent-box]');
 if(!box)return ()=>{};
 const title=intentTitle(box).value;
 const result=intentResult(box);
 const edit=result.querySelector('[data-intent-scope]');
 const card=result.querySelector('[data-it-confirmed],[data-intent-pending][data-kind]');
 const kind=card?.dataset.kind;
 const scope=edit?edit.value:card?.scope;
 const confirmed=card?.hasAttribute('data-it-confirmed');
 const ignored=result.querySelector('[data-op="intent-again"]');
 return ()=>{
  const target=el.querySelector('[data-intent-box]');
  if(!title||!target)return;
  const input=intentTitle(target);
  input.value=title;
  intentPreview(input);
  if(ignored){intentIgnore(target);return}
  if(!kind)return;
  if(confirmed)intentAdopt(target,kind,scope);
  else intentOffer(target,kind,edit?{scope,editing:true}:{});
 };
}
function intentIgnore(box){
 intentResult(box).innerHTML='<div class="it-row it-muted">'+small(tr('已取消本次确认。','Confirmation canceled.'))+btn('intent-again',tr('重新识别','Try again'))+'</div>';
}
async function intentAction(op,b){
 const box=b.closest('[data-intent-box]'),input=intentTitle(box),result=intentResult(box);
 const card=result.querySelector('[data-kind][data-it-confirmed],[data-kind][data-intent-pending]');
 const kind=card?.dataset.kind;
 if(op==='intent-example'){intentExample(box);return}
 if(op==='intent-reset'){input.value='';intentClear(box);input.focus();return}
 if(op==='intent-pick'){intentOffer(box,b.dataset.kind);return}
 if(op==='intent-adjust'){
  intentOffer(box,kind||'其他',{editing:true,scope:card?.scope});
  const field=result.querySelector('[data-intent-scope]');
  field.focus();field.select();return;
 }
 if(op==='intent-ignore'){intentIgnore(box);return}
 if(op==='intent-again'){intentPreview(input);return}
 if(op==='intent-accept'){
  const field=card.querySelector('[data-intent-scope]');
  const scope=field?field.value.trim():card.scope;
  if(!scope){field.focus();notice(tr('请写一句这次想怎么做。','Describe what you want to do.'));return}
  intentAdopt(box,kind,scope);return;
 }
 if(op==='intent-copy'){
  const text=intentDraft(input.value.trim(),kind,card.scope);
  try{await navigator.clipboard.writeText(text);b.textContent=tr('已复制','Copied')}
  catch{
   const draft=result.querySelector('[data-it-draft]')||document.createElement('textarea');
   draft.className='tm-copy';draft.readOnly=true;draft.dataset.itDraft='';
   draft.setAttribute('aria-label',tr('已确认的要求','Confirmed request'));draft.value=text;
   card.append(draft);draft.focus();draft.select();notice(tr('已选中要求，请按 Ctrl+C 复制。','Request selected. Press Ctrl+C to copy.'));
  }
  return;
 }
 if(op==='intent-open'){
  state={...blank,view:'multi',tool:'codex',seed:{title:input.value.trim(),kind,scope:card.scope}};
  renderHub();
 }
}
