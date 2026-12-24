// A review plan is local until the user pastes it or confirms a terminal run.
const toolNames={codex:'Codex',claude:'Claude Code',gemini:'Gemini CLI',cursor:'Cursor CLI'};
const toolHints=()=>({codex:tr('关联对话轮次','Link chat turns'),claude:'Claude Code JSON',gemini:tr('CLI 或 API 用量 JSON','CLI or API usage JSON'),cursor:'Cursor CLI JSON'});
const toolKeys=Object.keys(toolNames);
const reviewKinds=['PR刷新','调试','开发','备份','资料整理','评测','方案分析','其他'];
const reviewStatus=()=>({pending:tr('待执行','Pending'),running:tr('终端运行中','Running in terminal'),recorded:tr('已记录用量','Usage recorded'),failed:tr('终端未完成','Run incomplete'),unmeasured:tr('未提供用量','No usage reported')});
const linked=()=>data.linked||[];
const currentLinked=()=>linked().find(t=>t.id===state.ticket);
const accepted=t=>t.vote==='ok'||t.vote==='less';
const ticketState=t=>accepted(t)?'done':['pending','running'].includes(t.status)?'active':'waiting';
const idAttr=t=>'data-ticket="'+esc(t.id)+'"';
const multiOpt=(v,label,selected)=>'<option value="'+esc(v)+'"'+(v===selected?' selected':'')+'>'+esc(label)+'</option>';
let usageDraft=null;

function linkedCard(t){
 const status=ticketState(t),idx=toolKeys.indexOf(t.source);
 const step=t.vote?rateName[t.vote]:reviewStatus()[t.status];
 return '<article class="ah-case" data-status="'+status+'"><span class="ah-mark c'+idx+'">'+['CX','CL','GM','CU'][idx]+'</span>'+
  '<div><div class="ah-top"><button class="ah-name" type="button" data-op="mt-open" '+idAttr(t)+'>'+esc(t.title)+'</button>'+pill(status)+'</div>'+
  '<div class="ah-prose">'+esc(t.scope)+'</div>'+meta(toolNames[t.source]+' · '+step+(t.output==null?'':tr(' · 输出 ',' · Output ')+num(t.output)+tr(' Token',' tokens')))+
  '</div><div class="ah-side-actions">'+btn('mt-open',t.status==='pending'?tr('查看指令','View instructions'):!t.vote&&t.status==='recorded'?tr('评价结果','Rate result'):tr('查看详情','View details'),'',idAttr(t))+'</div></article>';
}
function toolChoices(source){
 return '<div class="mt-tools" role="group" aria-label="'+tr('选择工具','Choose a tool')+'">'+toolKeys.map((key,i)=>{
  const ds=key==='claude'&&data.deepseek;
  const found=data.tools?.[key]||ds,status=ds?tr('DeepSeek 配置','DeepSeek setup'):found?(key==='codex'?tr('本机对话','Local chats'):tr('可用终端','CLI detected')):(key==='codex'?tr('复制指令','Copy instructions'):tr('复制或导入','Copy or import'));
  return smallButton('mt-source','<span class="mt-symbol mt-'+key+'">'+['CX','CL','GM','CU'][i]+'</span><span><b>'+toolNames[key]+'</b>'+
   '<small>'+(found?'● ':'')+status+'</small></span>','data-source="'+key+'"'+tmSelected(source===key));
 }).join('')+'</div>';
}
function multiView(){
 const source=state.tool||toolKeys.find(k=>data.tools?.[k])||'codex';
 const items=linked().filter(t=>t.source===source);
 const header=bar(tr('选择工具','Choose a tool'),data.live?btn('mt-sync',ico('sync')+tr(' 同步结果',' Sync results')):'')+toolChoices(source);
 const caption='<div data-mt-hint>'+toolGuide(source)+'</div>';
 const pending=data.live&&state.seed?'<section class="ah-card"><strong>'+esc(state.seed.title)+'</strong>'+
  meta(state.seed.scope)+'<div class="ah-cta">'+btn('mt-record',tr('保存到本机','Save locally'),'ah-go')+btn('mt-cancel',tr('取消','Cancel'))+
  small(tr('仅记录任务，不会发送或执行。','Saves the task locally. Nothing is sent or run.'))+'</div></section>':'';
 return '<section class="mt-main">'+header+caption+pending+
  '<div data-mt-list>'+toolHistory(source,items)+'</div></section>';
}
function dsButton(command){
 return '<textarea class="tm-copy" readonly data-dscmd aria-label="'+tr('DeepSeek 终端命令','DeepSeek terminal command')+'">'+esc(command)+'</textarea>'+btn('mt-dscopy',tr('复制 PowerShell 命令','Copy PowerShell command'));
}
function toolGuide(source){
 if(source!=='claude'||!data.deepseek)return meta(toolHint(source));
 const check=data.deepseek.check;
 const counts=check&&check.inputs!=null&&check.output!=null?tr(' · 输入 ',' · Input ')+num(check.inputs)+tr(' · 输出 ',' · Output ')+num(check.output)+tr(' Token',' tokens'):'';
 return '<div class="tm-panel"><b>Claude Code → DeepSeek Flash</b>　'+
  (check?tr('上次测试通过 · ','Last test passed · ')+when(check.checked)+counts:tr('已安装，尚未验证账号','Installed · Account unverified'))+
  '<div>'+tr('双击项目里的 Check-DeepSeek.cmd，在本机输入 RUN，再粘贴密钥并回车。测试可能扣费，完成后点「同步结果」。','Open Check-DeepSeek.cmd in the project, type RUN, paste the key in the local terminal and press Enter. The test may incur charges. When done, select “Sync results”.')+'</div>'+
  '<details class="mt-command"><summary>'+tr('也可以复制测试命令','Copy the test command instead')+'</summary>'+dsButton(data.deepseek.command)+'</details></div>';
}
function toolHint(source){
 const found=data.tools?.[source];
 return (found?tr('已检测到 ','Detected ')+found+tr('，未核验登录。','. Sign-in unverified. '):tr('未检测到命令行，可手动复制指令。','CLI not detected. Copy the instructions manually. '))+
  (source==='codex'?tr('完成后可从本机对话中关联实际执行的轮次。','When done, link the turns used for this task from a local chat.'):(found?tr('在终端确认执行后可回填，或手动导入。','Confirm the run in your terminal to sync results, or import usage manually.'):tr('完成后可导入 ','When done, import ')+toolHints()[source]+tr('，也可以只评价。',' or simply rate the result.')));
}
function toolHistory(source,items){
 const checked=items.filter(t=>t.vote);
 const stats=checked.length?checked.filter(accepted).length+' / '+checked.length+tr(' 已验收',' accepted'):tr(items.length+' 项',items.length+(items.length===1?' task':' tasks'));
 return bar(toolNames[source]+tr(' 任务记录',' tasks'),small(stats))+
  (items.length?'<div class="ah-flow">'+items.map(linkedCard).join('')+'</div>':meta(tr('暂无记录。在「意思澄清」确认要求后，可点「记到多工具」。','No tasks yet. Confirm your request in Clarify, then select “Add to Tools”.')));
}
const selectedTool=()=>el.querySelector('[data-op="mt-source"][aria-pressed=true]').dataset.source;
// Render only the board's template in English. Keep the task text verbatim.
function displayInstruction(t){
 if(!isEnglish())return t.prompt;
 if(t.mode==='unspecified')return intentDraft(t.title,t.kind,t.scope)+
  '\nUse only the materials I provide or specify. Do not edit files, commit, push or contact anyone.';
 const strategy={
  save:'Start with changes and necessary evidence. Expand only if something looks unusual. Keep the report short and verify key facts.',
  balance:'Check the current state and relevant materials. Gather more context if needed. List conclusions and open questions.',
  deep:'Check the history, edge cases and risks. Cross-check the evidence. State what was verified and what remains unresolved.'
 }[t.mode];
 if(!strategy)return t.prompt;
 if(t.kind==='周报整理')return 'Draft a weekly report.'+(t.scope.startsWith('只')?'':' '+strategy)+'\n'+
  intentDraft(t.title,t.kind,t.scope)+'\nUse only the materials I provide or specify. Ask if the reporting period is unclear. '+
  'Mark unsupported claims for confirmation. Do not edit files or send the report.';
 return 'Perform a read-only review. '+strategy+'\nTask · '+t.title+'\nVerify and provide evidence for the following scope · '+t.scope+
  '\nDo not edit files, commit, push or contact anyone. Tell me which materials are missing.';
}
function linkedInstruction(t){
 if(!t.prompt)return '';
 const command=t.command?'<details class="mt-command"><summary>'+tr('用 '+toolNames[t.source]+' 终端执行并回填','Run in '+toolNames[t.source]+' and sync results')+'</summary>'+
  meta(tr('在你信任的项目目录打开 PowerShell，粘贴命令。确认后输入 RUN 才会调用本机账号，可能产生费用。工具沿用原有权限。','Open PowerShell in a trusted project folder and paste the command. Type RUN to use your local account and its existing permissions. Charges may apply.'))+
  '<textarea class="tm-copy" readonly data-command aria-label="'+tr('终端命令','Terminal command')+'">'+esc(t.command)+'</textarea>'+btn('mt-command',tr('复制 PowerShell 命令','Copy PowerShell command'))+'</details>':'';
 const ds=t.dsCommand?'<details class="mt-command" open><summary>'+tr('通过 DeepSeek Flash 复查并回填','Review with DeepSeek Flash and sync results')+'</summary>'+
  meta(tr('请在可信项目的 PowerShell 中执行。确认后会使用你的 DeepSeek 余额，可将复查指令和相关项目内容发给 DeepSeek。密钥在终端单独输入。','Use PowerShell in a trusted project folder. Confirming uses your DeepSeek balance and can send the instructions and related project content to DeepSeek. Enter the key separately in the terminal.'))+dsButton(t.dsCommand)+'</details>':'';
 return '<section class="ah-card"><strong>'+tr('在 '+toolNames[t.source]+' 中复查','Review in '+toolNames[t.source])+'</strong>'+
  '<textarea class="tm-copy" readonly data-instruction aria-label="'+tr('任务指令','Task instructions')+'">'+esc(displayInstruction(t))+'</textarea>'+
  '<div class="ah-cta">'+btn('mt-copy',tr('复制指令','Copy instructions'),'ah-go')+small(tr('粘贴到对应工具并发送。不会自动切换模型。','Paste into the selected tool and send it yourself. The model stays unchanged.'))+'</div>'+ds+command+'</section>';
}
function codexLink(){
 const opts=new Map(Object.entries(data.reports).map(([id,rep])=>[id,rep.title||id]));
 data.recent.forEach(chat=>opts.set(chat.id,chat.title+(chat.folder?' · '+chat.folder:'')));
 if(!opts.size)return meta(tr('没有可用的本机对话。可在顶部刷新，或先评价结果。','No local chats available. Refresh at the top or rate the result first.'));
 return '<div class="mt-link"><label>'+tr('在哪条 Codex 对话里执行的？','Which Codex chat did you use?')+'<select class="ah-input" data-mt-report><option value="">'+tr('请选择对话','Select a chat')+'</option>'+
  [...opts].map(([id,title])=>multiOpt(id,title,'')).join('')+'</select></label><div data-mt-turns></div></div>';
}
function showTurns(id){
 const report=data.reports[id];
 let html=data.recent.some(t=>t.id===id)?btn('mt-read',report?tr('重新读取这条对话','Reload this chat'):tr('读取这条对话的用量','Load usage for this chat')):'';
 if(report){
  const number=(name,label)=>'<label>'+label+'<input type="number" class="ah-input" data-mt-turn="'+name+'" min="1" max="'+report.turns+'" placeholder="'+tr('轮次','Turn')+'"></label>';
  html+=meta(tr('共 '+report.turns+' 轮。只选择执行这次任务的完整轮次，包含重试。','Turns in this chat · '+report.turns+'. Select only the completed turns for this task, including retries.'))+
   '<div class="mt-pair">'+number('first',tr('起始轮','First turn'))+number('last',tr('结束轮','Last turn'))+'</div><div class="tm-caption" data-mt-preview></div>'+btn('mt-attach',tr('关联所选轮次','Link selected turns'),'ah-go');
 }
 el.querySelector('[data-mt-turns]').innerHTML=html;
}
function externalLink(t){
 let view=meta(tr('导入本次任务的单份 ','Import one ')+toolHints()[t.source]+tr('。只保留模型、原始计数和去重摘要。',' file for this task. Only model names, raw counts and a checksum for deduplication are saved.'))+
  btn('mt-file',tr('选择用量 JSON','Select usage JSON'))+'<input type="file" accept=".json,application/json" data-mt-file hidden>';
 if(usageDraft?.id===t.id)view+='<div class="tm-panel"><b>'+tr('确认用量 · ','Confirm usage · ')+toolNames[t.source]+'</b>'+readingBlock(usageDraft.fields)+
  '<div class="ah-cta">'+btn('mt-import',tr('确认关联','Confirm link'),'ah-go')+btn('mt-cancel',tr('取消','Cancel'))+'</div></div>';
 return view;
}
function linkedResults(t){
 const available=t.status==='recorded'||t.status==='unmeasured';
 let html='<section class="ah-card">'+bar(tr('本次结果','Result'),data.live?btn('mt-sync',ico('sync')+tr(' 同步结果',' Sync results')):'');
 if(t.status==='recorded'){
  html+='<div class="tm-panel">'+readingBlock(t)+'</div>'+small(t.source==='codex'?tr('输入已含缓存。此处只做任务归属，不再累计。','Input includes cached tokens. Linking a task does not count them again.'):tr('展示来源原始计数，不合并各工具的缓存或费用。','These are the tool’s own counts. Cache use and costs stay separate across tools.'));
 }else if(t.status==='running'){
  html+=meta(tr('等待终端返回。终端结束后点「同步结果」。','Waiting for the terminal. Select “Sync results” when the run finishes.'));
 }else if(data.live){
  if(t.status==='failed')html+=meta(tr('终端未完成，未自动重试。可补录用量，或创建新任务。','The run did not finish. No automatic retry was made. Add usage manually or create another task.'));
  if(t.vote)html+=meta(tr('补录后需要重新确认评价。','Rate the result again after adding usage.'));
  html+=t.source==='codex'?codexLink():externalLink(t);
  if(!available)html+='<div class="ah-cta">'+btn('mt-done',tr('已执行，只评价','Done · Rate only'))+small(tr('没有用量时也能记录结果。','You can rate a result even without usage data.'))+'</div>';
 }
 if(available){
  if(data.live)html+='<div class="tm-line tm-foot" role="group" aria-label="'+tr('评价结果','Rate result')+'">'+Object.entries(rateName).map(([id,label])=>smallButton('mt-vote',label,'data-vote="'+id+'"'+tmSelected(id===t.vote))).join('')+'</div>';
  if(t.vote)html+=meta(tr('本次评价为「'+rateName[t.vote]+'」。','Your feedback · '+rateName[t.vote]));
 }
 return html+'</section>';
}
function linkedDetails(){
 const t=currentLinked();
 if(!t)return bar(tr('任务已移除','Task removed'),btn('multi',tr('返回多工具','Back to Tools')));
 const status=ticketState(t);
 return bar(tr('多工具任务','Tool task'),btn('mt-list',ico('left')+tr(' 返回',' Back')))+
  '<section class="ah-card"><div class="ah-top"><strong class="ah-fill">'+esc(t.title)+'</strong>'+pill(status)+'</div>'+
  meta(toolNames[t.source]+(t.service?' → '+t.service:'')+' · '+intentLabel(t.kind)+' · '+when(t.created))+
  info(tr('完成标准','Success criteria'),t.scope)+info(tr('执行记录','Run status'),reviewStatus()[t.status])+'</section>'+
  linkedInstruction(t)+linkedResults(t)+(data.live?'<div class="tm-line">'+btn('mt-repeat',tr('再做同类任务','Repeat task'))+
  (t.status==='running'?'':btn('mt-delete',tr('移除记录','Remove task'),'tm-right'))+'</div>':'');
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
  if(file.size>8*1024*1024)throw new Error(tr('请选择不超过 8 MiB 的用量 JSON。','Choose a usage JSON file up to 8 MiB.'));
  const bytes=await file.arrayBuffer();
  const fields=extractUsage(JSON.parse(new TextDecoder().decode(bytes)));
  if(fields.source!==task.source)throw new Error(tr('这份数据看起来来自 ','This looks like a ')+toolNames[fields.source]+tr('，请选择 ',' export. Choose usage data from ')+toolNames[task.source]+tr(' 的用量。','.'));
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  if(currentLinked()?.id!==task.id)return;
  fields.digest=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
  usageDraft={id:task.id,fields};notice(tr('请核对来源和计数，再确认关联。','Check the source and counts before linking.'));
 }catch(e){notice(e instanceof SyntaxError?tr('请选择单份有效的 JSON 文件。','Choose one valid JSON file.'):e.message||tr('无法读取用量。','Could not read usage.'))}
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
  usageDraft=null;notice(tr('已记录到本机。','Saved locally.'));renderHub();return;
 }
 if(op==='mt-command'||op==='mt-copy'||op==='mt-dscopy'){
  const target=el.querySelector(op==='mt-dscopy'?'[data-dscmd]':op==='mt-command'?'[data-command]':'[data-instruction]');
  try{await navigator.clipboard.writeText(target.value);notice(op!=='mt-copy'?tr('已复制。请在可信项目的 PowerShell 窗口中执行。','Copied. Run in PowerShell in a trusted project folder.'):tr('已复制。请粘贴到 ','Copied. Paste into ')+toolNames[t.source]+tr(' 中。','.'))}
  catch{target.focus();target.select();notice(tr('已选中文字，请按 Ctrl+C 复制。','Text selected. Press Ctrl+C to copy.'))}
  return;
 }
 if(op==='mt-open')state={...blank,view:'linked',ticket:b.dataset.ticket};
 else if(op==='mt-sync'){
  if(!await write('task_sync',''))return;
  notice(tr('已同步多工具任务。','Tool tasks synced.'));
 }else if(!t)return;
 else if(op==='mt-list'||op==='mt-repeat'){
  state={...blank,view:'multi',tool:t.source};
  if(op==='mt-repeat')state.seed={title:t.title,scope:t.scope,kind:reviewKinds.includes(t.kind)||Object.hasOwn(data.strategies||{},t.kind)?t.kind:'其他'};
 }else if(op==='mt-file'){el.querySelector('[data-mt-file]').click();return}
 else if(op==='mt-import'){
  if(usageDraft?.id!==t.id||!await write('task_usage',t.id,usageDraft.fields))return;
  notice(tr('已关联本次用量，请评价实际效果。','Usage linked. Rate the result.'));
 }else if(op==='mt-read'){
  const select=el.querySelector('[data-mt-report]'),id=select.value;
  if(await write('analyze',id)&&select.value===id)showTurns(id);
  return;
 }else if(op==='mt-attach'){
  if(!await write('task_codex',t.id,codexRange()))return;
  notice(tr('已关联所选轮次，请评价实际效果。','Turns linked. Rate the result.'));
 }else if(op==='mt-vote'){
  const vote=t.vote===b.dataset.vote?'clear':b.dataset.vote;
  if(!await write('task_rate',t.id,vote))return;
  notice(vote==='clear'?tr('已撤销评价。','Rating cleared.'):tr('已记录这次任务的反馈。','Feedback saved for this task.'));
 }else if(op==='mt-done'){
  if(!await write('task_done',t.id))return;
  notice(tr('可以评价结果，也可以稍后补充用量。','Rate the result now or add usage later.'));
 }else if(op==='mt-delete'){
  if(!window.confirm(tr('移除这条本地任务和评价？原对话和工具里的记录会保留。','Remove this local task and its rating? Your original chat and tool history will stay intact.')))return;
  if(!await write('delete_task',t.id))return;
  state={...blank,view:'multi',tool:t.source};notice(tr('已移除本地任务。','Local task removed.'));
 }
 usageDraft=null;
 renderHub();
}
