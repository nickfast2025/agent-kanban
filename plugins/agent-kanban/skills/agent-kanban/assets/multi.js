// A review plan is local until the user pastes it or confirms a terminal run.
const toolNames={codex:'Codex',claude:'Claude Code',gemini:'Gemini CLI',cursor:'Cursor CLI'};
const toolHints={codex:'关联对话轮次',claude:'Claude Code JSON',gemini:'CLI 或 API 用量 JSON',cursor:'Cursor CLI JSON'};
const toolKeys=Object.keys(toolNames);
const reviewKinds=['PR刷新','调试','开发','备份','资料整理','评测','方案分析','其他'];
const reviewStatus={pending:'待执行',running:'终端运行中',recorded:'已记录用量',failed:'终端未完成',unmeasured:'未提供用量'};
const linked=()=>data.linked||[];
const currentLinked=()=>linked().find(t=>t.id===state.ticket);
const accepted=t=>t.vote==='ok'||t.vote==='less';
const ticketState=t=>accepted(t)?'done':['pending','running'].includes(t.status)?'active':'waiting';
const idAttr=t=>'data-ticket="'+esc(t.id)+'"';
const multiOpt=(v,label,selected)=>'<option value="'+esc(v)+'"'+(v===selected?' selected':'')+'>'+esc(label)+'</option>';
let usageDraft=null;

function linkedCard(t){
 const status=ticketState(t),idx=toolKeys.indexOf(t.source);
 const step=t.vote?rateName[t.vote]:reviewStatus[t.status];
 return '<article class="ah-case" data-status="'+status+'"><span class="ah-mark c'+idx+'">'+['CX','CL','GM','CU'][idx]+'</span>'+
  '<div><div class="ah-top"><button class="ah-name" type="button" data-op="mt-open" '+idAttr(t)+'>'+esc(t.title)+'</button>'+pill(status)+'</div>'+
  '<div class="ah-prose">'+esc(t.scope)+'</div>'+meta(toolNames[t.source]+' · '+step+(t.output==null?'':' · 输出 '+num(t.output)+' Token'))+
  '</div><div class="ah-side-actions">'+btn('mt-open',t.status==='pending'?'查看指令':!t.vote&&t.status==='recorded'?'评价结果':'查看详情','',idAttr(t))+'</div></article>';
}
function toolChoices(source){
 return '<div class="mt-tools" role="group" aria-label="选择工具">'+toolKeys.map((key,i)=>{
  const ds=key==='claude'&&data.deepseek;
  const found=data.tools?.[key]||ds,status=ds?'DeepSeek 配置':found?(key==='codex'?'本机对话':'可用终端'):(key==='codex'?'复制指令':'复制或导入');
  return smallButton('mt-source','<span class="mt-symbol mt-'+key+'">'+['CX','CL','GM','CU'][i]+'</span><span><b>'+toolNames[key]+'</b>'+
   '<small>'+(found?'● ':'')+status+'</small></span>','data-source="'+key+'"'+tmSelected(source===key));
 }).join('')+'</div>';
}
function multiView(){
 const source=state.tool||toolKeys.find(k=>data.tools?.[k])||'codex';
 const items=linked().filter(t=>t.source===source);
 const header=bar('选择工具',data.live?btn('mt-sync',ico('sync')+' 同步结果'):'')+toolChoices(source);
 const caption='<div data-mt-hint>'+toolGuide(source)+'</div>';
 const pending=data.live&&state.seed?'<section class="ah-card"><strong>'+esc(state.seed.title)+'</strong>'+
  meta(state.seed.scope)+'<div class="ah-cta">'+btn('mt-record','保存到本机','ah-go')+btn('mt-cancel','取消')+
  small('仅记录任务，不会发送或执行。')+'</div></section>':'';
 return '<section class="mt-main">'+header+caption+pending+
  '<div data-mt-list>'+toolHistory(source,items)+'</div></section>';
}
function dsButton(command){
 return '<textarea class="tm-copy" readonly data-dscmd aria-label="DeepSeek 终端命令">'+esc(command)+'</textarea>'+btn('mt-dscopy','复制 PowerShell 命令');
}
function toolGuide(source){
 if(source!=='claude'||!data.deepseek)return meta(toolHint(source));
 const check=data.deepseek.check;
 const counts=check&&check.inputs!=null&&check.output!=null?' · 输入 '+num(check.inputs)+' · 输出 '+num(check.output)+' Token':'';
 return '<div class="tm-panel"><b>Claude Code → DeepSeek Flash</b>　'+
  (check?'上次测试通过 · '+when(check.checked)+counts:'已安装，尚未验证账号')+
  '<div>双击项目里的 Check-DeepSeek.cmd，在本机输入 RUN，再粘贴密钥并回车。测试可能扣费，完成后点「同步结果」。</div>'+
  '<details class="mt-command"><summary>也可以复制测试命令</summary>'+dsButton(data.deepseek.command)+'</details></div>';
}
function toolHint(source){
 const found=data.tools?.[source];
 return (found?'已检测到 '+found+'，未核验登录。':'未检测到命令行，可手动复制指令。')+
  (source==='codex'?'完成后可从本机对话中关联实际执行的轮次。':(found?'在终端确认执行后可回填，或手动导入。':'完成后可导入 '+toolHints[source]+'，也可以只评价。'));
}
function toolHistory(source,items){
 const checked=items.filter(t=>t.vote);
 const stats=checked.length?checked.filter(accepted).length+' / '+checked.length+' 已验收':items.length+' 项';
 return bar(toolNames[source]+' 任务记录',small(stats))+
  (items.length?'<div class="ah-flow">'+items.map(linkedCard).join('')+'</div>':meta('暂无记录。在「意思澄清」确认要求后，可点「记到多工具」。'));
}
const selectedTool=()=>el.querySelector('[data-op="mt-source"][aria-pressed=true]').dataset.source;
function linkedInstruction(t){
 if(!t.prompt)return '';
 const command=t.command?'<details class="mt-command"><summary>用 '+toolNames[t.source]+' 终端执行并回填</summary>'+
  meta('在你信任的项目目录打开 PowerShell，粘贴命令。确认后输入 RUN 才会调用本机账号，可能产生费用。工具沿用原有权限。')+
  '<textarea class="tm-copy" readonly data-command aria-label="终端命令">'+esc(t.command)+'</textarea>'+btn('mt-command','复制 PowerShell 命令')+'</details>':'';
 const ds=t.dsCommand?'<details class="mt-command" open><summary>通过 DeepSeek Flash 复查并回填</summary>'+
  meta('请在可信项目的 PowerShell 中执行。确认后会使用你的 DeepSeek 余额，可将复查指令和相关项目内容发给 DeepSeek。密钥在终端单独输入。')+dsButton(t.dsCommand)+'</details>':'';
 return '<section class="ah-card"><strong>在 '+toolNames[t.source]+' 中复查</strong>'+
  '<textarea class="tm-copy" readonly data-instruction aria-label="任务指令">'+esc(t.prompt)+'</textarea>'+
  '<div class="ah-cta">'+btn('mt-copy','复制指令','ah-go')+small('粘贴到对应工具并发送。不会自动切换模型。')+'</div>'+ds+command+'</section>';
}
function codexLink(){
 const opts=new Map(Object.entries(data.reports).map(([id,rep])=>[id,rep.title||id]));
 data.recent.forEach(chat=>opts.set(chat.id,chat.title+(chat.folder?' · '+chat.folder:'')));
 if(!opts.size)return meta('没有可用的本机对话。可在顶部刷新，或先评价结果。');
 return '<div class="mt-link"><label>在哪条 Codex 对话里执行的？<select class="ah-input" data-mt-report><option value="">请选择对话</option>'+
  [...opts].map(([id,title])=>multiOpt(id,title,'')).join('')+'</select></label><div data-mt-turns></div></div>';
}
function showTurns(id){
 const report=data.reports[id];
 let html=data.recent.some(t=>t.id===id)?btn('mt-read',report?'重新读取这条对话':'读取这条对话的用量'):'';
 if(report){
  const number=(name,label)=>'<label>'+label+'<input type="number" class="ah-input" data-mt-turn="'+name+'" min="1" max="'+report.turns+'" placeholder="轮次"></label>';
  html+=meta('共 '+report.turns+' 轮。只选择执行这次任务的完整轮次，包含重试。')+
   '<div class="mt-pair">'+number('first','起始轮')+number('last','结束轮')+'</div><div class="tm-caption" data-mt-preview></div>'+btn('mt-attach','关联所选轮次','ah-go');
 }
 el.querySelector('[data-mt-turns]').innerHTML=html;
}
function externalLink(t){
 let view=meta('导入本次任务的单份 '+toolHints[t.source]+'。只保留模型、原始计数和去重摘要。')+
  btn('mt-file','选择用量 JSON')+'<input type="file" accept=".json,application/json" data-mt-file hidden>';
 if(usageDraft?.id===t.id)view+='<div class="tm-panel"><b>确认用量 · '+toolNames[t.source]+'</b>'+readingBlock(usageDraft.fields)+
  '<div class="ah-cta">'+btn('mt-import','确认关联','ah-go')+btn('mt-cancel','取消')+'</div></div>';
 return view;
}
function linkedResults(t){
 const available=t.status==='recorded'||t.status==='unmeasured';
 let html='<section class="ah-card">'+bar('本次结果',data.live?btn('mt-sync',ico('sync')+' 同步结果'):'');
 if(t.status==='recorded'){
  html+='<div class="tm-panel">'+readingBlock(t)+'</div>'+small(t.source==='codex'?'输入已含缓存。此处只做任务归属，不再累计。':'展示来源原始计数，不合并各工具的缓存或费用。');
 }else if(t.status==='running'){
  html+=meta('等待终端返回。终端结束后点「同步结果」。');
 }else if(data.live){
  if(t.status==='failed')html+=meta('终端未完成，未自动重试。可补录用量，或创建新任务。');
  if(t.vote)html+=meta('补录后需要重新确认评价。');
  html+=t.source==='codex'?codexLink():externalLink(t);
  if(!available)html+='<div class="ah-cta">'+btn('mt-done','已执行，只评价')+small('没有用量时也能记录结果。')+'</div>';
 }
 if(available){
  if(data.live)html+='<div class="tm-line tm-foot" role="group" aria-label="评价结果">'+Object.entries(rateName).map(([id,label])=>smallButton('mt-vote',label,'data-vote="'+id+'"'+tmSelected(id===t.vote))).join('')+'</div>';
  if(t.vote)html+=meta('本次评价为「'+rateName[t.vote]+'」。');
 }
 return html+'</section>';
}
function linkedDetails(){
 const t=currentLinked();
 if(!t)return bar('任务已移除',btn('multi','返回多工具'));
 const status=ticketState(t);
 return bar('多工具任务',btn('mt-list',ico('left')+' 返回'))+
  '<section class="ah-card"><div class="ah-top"><strong class="ah-fill">'+esc(t.title)+'</strong>'+pill(status)+'</div>'+
  meta(toolNames[t.source]+(t.service?' → '+t.service:'')+' · '+esc(intentLabel(t.kind))+' · '+when(t.created))+
  info('完成标准',t.scope)+info('执行记录',reviewStatus[t.status])+'</section>'+
  linkedInstruction(t)+linkedResults(t)+(data.live?'<div class="tm-line">'+btn('mt-repeat','再做同类任务')+
  (t.status==='running'?'':btn('mt-delete','移除记录','tm-right'))+'</div>':'');
}
function multiChange(t){
 if(t.matches('[data-mt-file]')){previewUsage(t.files[0]);t.value='';return true}
 if(t.matches('[data-mt-report]')){showTurns(t.value);return true}
 return false;
}
function codexRange(){
 const turn=k=>el.querySelector('[data-mt-turn="'+k+'"]').valueAsNumber;
 return {thread:el.querySelector('[data-mt-report]').value,first:turn('first'),last:turn('last')};
}
async function previewUsage(file){
 if(!file||!data.live)return;
 /*LOCAL_ONLY*/
 const task=currentLinked();
 usageDraft=null;
 try{
  if(file.size>8*1024*1024)throw new Error('请选择不超过 8 MiB 的用量 JSON。');
  const bytes=await file.arrayBuffer();
  const fields=extractUsage(JSON.parse(new TextDecoder().decode(bytes)));
  if(fields.source!==task.source)throw new Error('这份数据看起来来自 '+toolNames[fields.source]+'，请选择 '+toolNames[task.source]+' 的用量。');
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  if(currentLinked()?.id!==task.id)return;
  fields.digest=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
  usageDraft={id:task.id,fields};notice('请核对来源和计数，再确认关联。');
 }catch(e){notice(e instanceof SyntaxError?'请选择单份有效的 JSON 文件。':e.message||'无法读取用量。')}
 if(currentLinked()?.id===task.id)render();
 /*END_LOCAL*/
}
async function multiAction(op,b){
 const t=currentLinked();
 if(op==='mt-source'){
  const source=b.dataset.source;
  if(selectedTool()===source)return;
  state.tool=source;
  el.querySelectorAll('[data-op="mt-source"]').forEach(node=>node.setAttribute('aria-pressed',String(node===b)));
  el.querySelector('[data-mt-list]').innerHTML=toolHistory(source,linked().filter(item=>item.source===source));
  el.querySelector('[data-mt-hint]').innerHTML=toolGuide(source);return;
 }
 if(op==='mt-cancel'){delete state.seed;renderHub();return}
 if(op==='mt-record'&&state.seed){
  const task={...state.seed,source:selectedTool(),mode:'unspecified',difficulty:'unspecified'};
  if(!await write('new_task','',task))return;
  state={...blank,view:'linked',ticket:data.createdTask};
  usageDraft=null;notice('已记录到本机。');renderHub();return;
 }
 if(op==='mt-command'||op==='mt-copy'||op==='mt-dscopy'){
  const target=el.querySelector(op==='mt-dscopy'?'[data-dscmd]':op==='mt-command'?'[data-command]':'[data-instruction]');
  try{await navigator.clipboard.writeText(target.value);notice(op!=='mt-copy'?'已复制。请在可信项目的 PowerShell 窗口中执行。':'已复制。请粘贴到 '+toolNames[t.source]+' 中。')}
  catch{target.focus();target.select();notice('已选中文字，请按 Ctrl+C 复制。')}
  return;
 }
 if(op==='mt-open')state={...blank,view:'linked',ticket:b.dataset.ticket};
 else if(op==='mt-sync'){
  if(!await write('task_sync',''))return;
  notice('已同步多工具任务。');
 }else if(!t)return;
 else if(op==='mt-list'||op==='mt-repeat'){
  state={...blank,view:'multi',tool:t.source};
  if(op==='mt-repeat')state.seed={title:t.title,scope:t.scope,kind:reviewKinds.includes(t.kind)||Object.hasOwn(data.strategies||{},t.kind)?t.kind:'其他'};
 }else if(op==='mt-file'){el.querySelector('[data-mt-file]').click();return}
 else if(op==='mt-import'){
  if(usageDraft?.id!==t.id||!await write('task_usage',t.id,usageDraft.fields))return;
  notice('已关联本次用量，请评价实际效果。');
 }else if(op==='mt-read'){
  const select=el.querySelector('[data-mt-report]'),id=select.value;
  if(await write('analyze',id)&&select.value===id)showTurns(id);
  return;
 }else if(op==='mt-attach'){
  if(!await write('task_codex',t.id,codexRange()))return;
  notice('已关联所选轮次，请评价实际效果。');
 }else if(op==='mt-vote'){
  const vote=t.vote===b.dataset.vote?'clear':b.dataset.vote;
  if(!await write('task_rate',t.id,vote))return;
  notice(vote==='clear'?'已撤销评价。':'已记录这次任务的反馈。');
 }else if(op==='mt-done'){
  if(!await write('task_done',t.id))return;
  notice('可以评价结果，也可以稍后补充用量。');
 }else if(op==='mt-delete'){
  if(!window.confirm('移除这条本地任务和评价？原对话和工具里的记录会保留。'))return;
  if(!await write('delete_task',t.id))return;
  state={...blank,view:'multi',tool:t.source};notice('已移除本地任务。');
 }
 usageDraft=null;
 renderHub();
}
