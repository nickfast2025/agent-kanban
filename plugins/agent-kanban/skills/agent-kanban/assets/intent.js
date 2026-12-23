// Draft text stays in the input. Matching never saves, submits, or changes a preference.
function intentMatches(value,rules){
 const text=value.normalize('NFKC').toLowerCase().replace(/[\s，。！？、,!?：:；;“”‘’「」#]/gu,'');
 if(!text||!rules||new RegExp(rules.skip,'u').test(text))return [];
 return rules.entries.filter(r=>r.pattern?new RegExp(r.pattern,'u').test(text):
  r.terms.some(word=>word.length===1?word===text:text.includes(word))).map(r=>r.kind);
}
const intentKinds=()=>[...new Set([...Object.keys(data.strategies||{}),...reviewKinds])];
const intentLabel=k=>k==='PR刷新'?'PR 刷新':k;
const intentResult=box=>box.querySelector('[data-intent-result]');
const intentTitle=box=>box.querySelector('[data-intent-title]');
const intentSample=()=>intentKinds().includes('周报整理')?'周报弄一下':'刷新一下 PR';
function intentBox(){
 return '<section class="it-quick" data-intent-box data-intent-quick>'+
  '<div class="it-row"><strong>'+ico('spark')+' 意思澄清</strong><span class="it-note">本机识别 · 不会自动发送</span></div>'+
  '<div class="it-row"><input class="ah-input" data-intent-title maxlength="120" autocomplete="off" aria-label="意思澄清" placeholder="试试「'+esc(intentSample())+'」">'+
  btn('intent-example','试用示例')+'</div><div data-intent-result aria-live="polite"></div></section>';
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
  example.dataset.op='intent-example';example.textContent='试用示例';
 }
}
function intentPreview(input,example=false){
 const box=input.closest('[data-intent-box]'),result=intentResult(box);
 intentClear(box);
 if(!input.value.trim())return;
 const reset=box.querySelector('[data-op="intent-example"]');
 if(reset){reset.dataset.op='intent-reset';reset.textContent='清空'}
 const hits=intentMatches(input.value,data.intentRules);
 if(!hits.length){
  result.innerHTML='<div class="it-row it-muted">'+small('还没看懂，能补充一下想做什么吗？')+btn('intent-adjust','补充要求')+'</div>';
  return;
 }
 if(hits.length>1){
  result.innerHTML='<div class="it-card" data-intent-pending><strong>可能涉及多个任务，这次先做哪一项？</strong>'+
   '<div class="it-actions">'+hits.map(k=>btn('intent-pick',esc(intentLabel(k)),'','data-kind="'+esc(k)+'"')).join('')+
   btn('intent-adjust','其他类型')+btn('intent-ignore','忽略')+'</div></div>';
  return;
 }
 intentOffer(box,hits[0],{example});
}
// Keep the confirmed wording separate from model and effort advice.
function requestedScope(title,kind){
 if(kind!=='周报整理')return scopeSuggestions({task:title},kind)[0];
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
 if(kind==='周报整理'){
  const parts=/^整理(本周|上周|上上周|下周)周报，分为已完成的事、遇到的问题和下周计划$/.exec(scope);
  if(parts)return parts[1]+'周报按「已完成的事、遇到的问题、下周计划」三项来写，可以吗？';
  return scope.replace(/[。？?]+$/,'')+'，可以吗？';
 }
 return '这次是要'+intentLabel(kind)+'，'+scope.replace(/[。？?]+$/,'')+'，对吗？';
}
function intentOffer(box,kind,{example=false,editing=false,scope=requestedScope(intentTitle(box).value.trim(),kind)}={}){
 const result=intentResult(box);
 const editor='<label>这次想怎么做？<input class="ah-input" data-intent-scope maxlength="64" autocomplete="off" value="'+esc(scope)+'"></label>';
 result.innerHTML='<div class="it-card" data-intent-pending data-kind="'+esc(kind)+'">'+
  (editing?editor:'<div class="it-question">'+(example?'<span>示例</span>':'')+esc(intentQuestion(kind,scope))+'</div>')+
  '<div class="it-actions">'+btn('intent-accept',editing?'确认修改':'对，就这样','ah-go')+
  (editing?btn('intent-ignore','取消'):btn('intent-adjust','改一下'))+'</div></div>';
 result.querySelector('[data-intent-pending]').scope=scope;
}
function intentDraft(title,kind,scope=requestedScope(title,kind)){
 return '已确认任务「'+intentLabel(kind)+'」。\n原始要求是「'+title+'」。\n以这次确认的要求为准「'+scope+'」。';
}
function intentAdopt(box,kind,scope){
 const result=intentResult(box),title=intentTitle(box).value.trim();
 if(!title||!intentKinds().includes(kind)||!scope)return;
 result.innerHTML='<div class="it-card" data-it-confirmed data-kind="'+esc(kind)+'">'+
  '<div class="it-label">✓ 已确认 · '+esc(intentLabel(kind))+'</div>'+
  '<div class="it-question" data-it-scope>'+esc(scope)+'</div>'+
  '<div class="it-actions">'+btn('intent-copy','复制要求','ah-go')+btn('intent-adjust','改一下')+
  btn('intent-open','记到多工具','ah-link')+'</div></div>';
 result.querySelector('[data-it-confirmed]').scope=scope;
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
 if(op==='intent-ignore'){
  result.innerHTML='<div class="it-row it-muted">'+small('已取消本次确认。')+btn('intent-again','重新识别')+'</div>';
  return;
 }
 if(op==='intent-again'){intentPreview(input);return}
 if(op==='intent-accept'){
  const field=card.querySelector('[data-intent-scope]');
  const scope=field?field.value.trim():card.scope;
  if(!scope){field.focus();notice('请写一句这次想怎么做。');return}
  intentAdopt(box,kind,scope);return;
 }
 if(op==='intent-copy'){
  const text=intentDraft(input.value.trim(),kind,card.scope);
  try{await navigator.clipboard.writeText(text);b.textContent='已复制'}
  catch{
   const draft=result.querySelector('[data-it-draft]')||document.createElement('textarea');
   draft.className='tm-copy';draft.readOnly=true;draft.dataset.itDraft='';
   draft.setAttribute('aria-label','已确认的要求');draft.value=text;
   card.append(draft);draft.focus();draft.select();notice('已选中要求，请按 Ctrl+C 复制。');
  }
  return;
 }
 if(op==='intent-open'){
  state={...blank,view:'multi',tool:'codex',seed:{title:input.value.trim(),kind,scope:card.scope}};
  renderHub();
 }
}
