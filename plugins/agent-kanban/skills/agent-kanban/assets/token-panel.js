const hubPages=['models','tokens','overview','preferences','multi'];
const usageTokens=n=>num(n)+tr(' Token',n===1?' token':' tokens');
const usageTurns=n=>num(n)+tr(' 轮',n===1?' turn':' turns');
const usageChats=n=>num(n)+tr(' 条对话',n===1?' chat':' chats');
const periodKeys=['today','week','month','all'];
const rateName={
 get miss(){return tr('省过头了','Too little')},
 get ok(){return tr('刚刚好','Just right')},
 get less(){return tr('还能再省','Could use less')},
 get fail(){return tr('未解决','Unresolved')}
};
const providerNames={claude:'Claude Code',gemini:'Gemini',cursor:'Cursor CLI'};
const hubOps=['hub','period','choosefile','importfile','cancelimport','deleteimport','sync-turns'];
let draftFile=null;
const tmAttr=i=>'data-index="'+i+'"';
const smallButton=(op,label,attrs='')=>'<button type="button" class="cursor-interaction" data-op="'+op+'" '+attrs+'>'+label+'</button>';
const tmSelected=ok=>' aria-pressed="'+ok+'"';
// Reused by the local intent clarification prompt.
const scopePresets={
 '周报整理':['按已完成、风险与阻塞、下周计划整理周报，缺少依据的内容标为待确认','按项目列出本周进展、可核实的结果和下一步','用三到五条要点概括本周成果及待办'],
 'PR刷新':['列出 PR 的新评论、检查结果和合并状态','说明哪些评审意见还需要我处理','确认改动是否已合并，并给出对应的 PR 或提交记录'],
 '维护者跟进':['说明维护者的回复，建议下一步怎么做','说明是否需要联系维护者，以及什么时候跟进','列出还需要我处理的评审意见'],
 '跟进和备份':['说明是否需要联系维护者，并确认本地备份完整','说明维护者的回复，建议下一步怎么做','备份本地改动，并核对文件是否完整'],
 '备份':['备份本地改动，并核对文件是否完整','列出已备份的文件和存放位置','试着恢复备份，确认文件能正常使用'],
 '调试':['复现并修复问题，确认原来的报错不再出现','找出问题原因，给出可复现的步骤','修复问题，并确认相关功能的回归测试通过'],
 '开发':['实现功能，实际走通一次主要操作','做出可以试用的版本，说明怎么操作','完成功能，确认正常和异常情况的测试都通过'],
 '资料整理':['整理出关键结论，附上可核对的出处','把资料按主题分类，合并重复内容','列出已完成的事、待办和下一步'],
 '评测':['用同一组任务对比效果和 Token 用量','列出测试结果和未通过的用例','解释结果差异，说明还有哪些不确定的地方'],
 '方案分析':['比较各个方案，推荐一个并说明理由','列出每个方案的成本、风险和适用场景','给出可执行的步骤，说明如何验证效果'],
 '其他':['给出明确结论，说明下一步怎么做','完成约定的交付物，说明在哪里查看','逐项核对要求，列出已完成和未解决的部分']
};
const scopePresetsEN={
 '周报整理':['Summarize progress, blockers and next week’s plans','List progress, verified results and next steps by project','Summarize this week’s results and tasks in 3 to 5 bullets'],
 'PR刷新':['List new PR comments, check results and merge status','Identify review comments that still need my attention','Confirm the merge and identify the PR or commit'],
 '维护者跟进':['Summarize the maintainer’s reply and suggest a next step','Tell me whether and when to contact the maintainer','List review comments that still need my attention'],
 '跟进和备份':['Check whether to follow up and verify the local backup','Summarize the maintainer’s reply and suggest a next step','Back up local changes and verify all files'],
 '备份':['Back up local changes and verify all files','List the backed-up files and their location','Test restoring the backup and verify the restored files'],
 '调试':['Reproduce and fix the bug, then confirm the error is gone','Find the cause and list steps to reproduce the issue','Fix the issue and confirm related regression tests pass'],
 '开发':['Build the feature and test the main workflow','Build a working version and explain how to use it','Build the feature and test normal and error cases'],
 '资料整理':['Summarize key findings and cite verifiable sources','Group materials by topic and remove duplicates','List completed work, open tasks and next steps'],
 '评测':['Compare results and token usage on the same tasks','List test results and identify failed cases','Explain differing results and remaining uncertainties'],
 '方案分析':['Compare options and explain your recommendation','List costs, risks and use cases for each option','List concrete steps and explain how to verify the result'],
 '其他':['State the conclusion and explain what to do next','Complete the requested work and tell me where to find it','Check each requirement and list finished and open items']
};
function scopeSuggestions(c,kind){
 let family=kind;
 if(kind==='PR刷新'&&/维护者|maintainer/i.test(c.task)){
  family=/备份|归档|backup/i.test(c.task+' '+(c.done||''))?'跟进和备份':'维护者跟进';
 }
 const presets=isEnglish()?scopePresetsEN:scopePresets;
 const options=Object.hasOwn(presets,family)?presets[family]:presets['其他'];
 if(family==='PR刷新'&&/合并记录|已合并|集成|是否合并|是否已合并/.test(c.task+' '+(c.done||''))){
  return [options[2],options[0],options[1]];
 }
 return options;
}
function freshCost(t){
 if(t.status!=='completed'||[t.input_tokens,t.cached_input_tokens,t.output_tokens].some(v=>!Number.isSafeInteger(v)||v<0)||t.cached_input_tokens>t.input_tokens)return null;
 return t.input_tokens-t.cached_input_tokens+t.output_tokens;
}
const turnText=(a,b)=>{
 const span=a+(a===b?'':'–'+b);
 return tr('第 '+span+' 轮',(a===b?'Turn ':'Turns ')+span);
};
function readyTurn(t){
 return !!(t.model?.trim()&&t.model!=='mixed'&&t.effort!=='mixed'&&
   (!('total_tokens' in t)||Number.isSafeInteger(t.total_tokens)&&t.total_tokens>=0)&&freshCost(t)!=null);
}
function latestTurn(rep){
 const t=rep?.timeline.at(-1);
 if(!t)return '';
 const active=t.status==='open';
 const status=active?tr('未结束','In progress'):t.status==='aborted'?tr('已中断','Interrupted'):tr('已结束','Completed');
 const amount=active?t.provisional:freshCost(t);
 return '<div class="tm-line"><strong>'+tr('原对话最新','Latest turn')+'</strong><span class="ah-fill">'+turnText(t.index,t.index)+' · '+status+
  (Number.isSafeInteger(amount)?' · '+(active?tr('暂计 ','So far '):'')+usageTokens(amount):'')+'</span>'+
  (data.live?smallButton('sync-turns',tr('更新轮次','Refresh turns')):'')+'</div>'+
  (active&&data.live?small(tr('此页可见时每 30 秒更新。结束后自动统计用量。','Updates every 30 seconds while visible. Final totals appear when the turn ends.')):'');
}
function rangeSummary(c,rep,first,last){
 if(!Number.isInteger(first)||!Number.isInteger(last)||first<1||last<first||last>rep.turns||last-first>=100){
  return tr('请选 1 至 100 个连续的已完成轮次。','Select 1 to 100 consecutive completed turns.');
 }
 const label=turnText(first,last);
 const rows=rep.timeline.filter(t=>t.index>=first&&t.index<=last).sort((a,b)=>a.index-b.index);
 const complete=rows.length===last-first+1&&new Set(rows.map(t=>t.index)).size===rows.length&&rows.every(readyTurn);
 const parts=complete?rows.map(freshCost):[];
 const addends=parts.length>1&&parts.length<=3?parts.map(num).join(' + ')+' = ':'';
 const total=complete?usageTokens(parts.reduce((n,x)=>n+x,0)):tr('用量不完整','Incomplete usage')+(rows.some(t=>t.status==='aborted')?tr(' · 含中断轮次',' · Includes interrupted turns'):rows.some(t=>t.status==='open')?tr(' · 尚未结束',' · Still running'):'');
 let result=label+' · '+addends+'<b>'+total+'</b>';
 const other=data.board.find(o=>o.key!==c.key&&o.thread===c.thread&&o.turns?.some(n=>n>=first&&n<=last));
 if(other){
  const overlap=other.turns.find(n=>n>=first&&n<=last);
  result+='<span class="tm-warning">'+tr('第 '+overlap+' 轮也在「'+esc(other.task)+'」里，请核对任务范围。','Turn '+overlap+' also belongs to “'+esc(other.task)+'”. Check the selected range.')+'</span>';
 }
 return result;
}
function hubView(){
 const hubNames=isEnglish()?['Model review','By turn','Usage monitor','Clarify','Tools']:['模型复盘','逐轮记录','用量监控','意思澄清','多工具'];
 const tabs=hubNames.map((label,i)=>smallButton('hub',label,tmAttr(i)+tmSelected(state.view===hubPages[i]))).join('');
 const page=state.view==='tokens'?healthView():state.view==='multi'?multiView():state.view==='models'?modelView():state.view==='preferences'?clarificationView():overview();
 return bar(tr('Token 管家','Token manager'),back())+'<nav class="tm-nav" aria-label="'+tr('Token 管家功能','Token manager views')+'">'+tabs+'</nav><section class="tm-body">'+page+'</section>';
}
/*LOCAL_ONLY*/
let watchKey='30',watching=true,watchData=null,watchBusy=false,watchError=false;
function monitorBody(){
 const tabs=[['30',tr('近 30 分钟','Last 30 min')],['60',tr('近 1 小时','Last hour')],['day',tr('今天','Today')],['week',tr('近 7 天','Last 7 days')]].map(([k,l])=>
  '<button type="button" data-watch="'+k+'" aria-pressed="'+(watchKey===k)+'">'+l+'</button>').join('');
 let html=bar(tr('本机用量监控',data.demo?'Sample usage monitor':'Local usage monitor'),'<button class="ah-action" type="button" data-watch="sync">'+ico('sync')+tr(' 更新',' Refresh')+'</button>')+
 '<div class="tm-range" role="group" aria-label="'+tr('监控时段','Monitoring period')+'">'+tabs+'</div>';
 if(!watching)return html+meta(tr('选择时段，查看本机用量。有读数的其他工具会自动显示。','Select a time range. Other tools appear only if they have usage data.'));
 if(watchError)return html+meta(tr('本机统计未完成，请点更新重试。','Usage could not be loaded. Select Refresh to try again.'));
 if(!watchData)return html+meta(tr('正在读取本机用量…','Loading usage…'));
 const {main,sub,ds,start,end}=watchData;
 const showDS=ds?.sessions>0;
 const items=showDS?[main,sub,ds]:[main,sub];
 const line=(label,fn)=>'<tr><th scope="row">'+label+'</th>'+items.map(r=>'<td>'+(r.sessions?num(fn(r)):'—')+'</td>').join('')+'</tr>';
 const total=main.fresh+main.output+sub.fresh+sub.output;
 return html+meta(when(start)+tr(' 至 ',' to ')+when(end)+tr(' · 本页可见时每分钟更新',data.demo?' · Fixed sample period':' · Updates every minute while visible'))+
 '<table><thead><tr><th>'+tr('Token','Tokens')+'</th><th>Codex<small>'+tr('主对话','Main chats')+'</small></th><th>Codex<small>'+tr('子智能体','Subagents')+'</small></th>'+(showDS?'<th>Claude Code<small>'+tr('DeepSeek 配置','DeepSeek profile')+'</small></th>':'')+'</tr></thead><tbody>'+
 line(tr('未缓存输入','Uncached input'),r=>r.fresh)+line(tr('输出','Output'),r=>r.output)+line(tr('两项合计','Subtotal'),r=>r.fresh+r.output)+line(tr('缓存读取','Cache reads'),r=>r.cached)+line(tr('有读数的会话','Chats with data'),r=>r.sessions)+'</tbody></table>'+
 '<div class="mt-tip">'+(main.sessions||sub.sessions?tr('Codex 合计 ','Codex total ')+usageTokens(total):tr('Codex 未采集到用量','Codex usage unavailable'))+(showDS?tr(' · Claude Code 合计 ',' · Claude Code total ')+usageTokens(ds.fresh+ds.output):'')+'</div>'+
 (items.some(r=>r.partial)?meta(tr('部分日志缺失、计数不全或超出读取上限，以上仅为已核对部分。','Some logs are missing, incomplete or too large. Only verified counts are shown.')):'')+
 meta(tr('按读数发生时间统计，合计不含缓存读取。','Usage is grouped by event time. Totals exclude cache reads. ')+(showDS?tr('Claude Code 输入含缓存写入。','Claude Code input includes cache writes. '):'')+tr('横线表示缺少读数。用量不能直接推算账单。','A dash means no data. Token counts do not show the amount billed.'));
}
async function monitorRead(){
 const box=el.querySelector('[data-monitor]');
 if(!box||!watching||watchBusy)return;
 const key=watchKey;
 watchBusy=true;
 try{
  const row=await request('local_usage',key);
  if(watchKey===key){watchData=row;watchError=false}
 }catch{watchError=true}
 finally{
  watchBusy=false;
  const active=el.querySelector('[data-monitor]');
  if(active){active.innerHTML=monitorBody();if(key!==watchKey)monitorRead()}
 }
}
if(data.live&&typeof inline!=='undefined'&&!inline){
 el.addEventListener('click',e=>{
  const b=e.target.closest('button[data-watch]');
  if(!b)return;
  watching=true;
  if(b.dataset.watch!=='sync')watchKey=b.dataset.watch;
  watchData=null;watchError=false;
  el.querySelector('[data-monitor]').innerHTML=monitorBody();
  monitorRead();
 });
 setInterval(()=>{if(!document.hidden)monitorRead()},60000);
}
/*END_LOCAL*/
function overview(){
 const key=state.period||'week',p=data.periods[key],reports=Object.values(data.reports);
 const ranges=[tr('今天','Today'),tr('本周','This week'),tr('本月','This month'),tr('全部','All')].map((s,i)=>smallButton('period',s,tmAttr(i)+tmSelected(periodKeys[i]===key))).join('');
 const dateLabel=reports.length===1&&reports[0].asof?tr(' · 快照 ',' · Snapshot ')+when(reports[0].asof):'';
 let view='<section class="ah-card"><div class="tm-line"><strong>'+tr('Codex 用量 · 已选报告','Codex usage · Selected reports')+'</strong><div class="tm-range" role="group" aria-label="'+tr('统计时段','Usage period')+'">'+ranges+'</div></div>';
 if(p?.count){
  const pct=p.fresh?100*p.inputs/p.fresh:0;
  view+='<div class="tm-main">'+num(p.fresh)+' <span class="tm-unit">'+tr('Token',p.fresh===1?'token':'tokens')+'</span></div>'+small(usageChats(p.threads)+' · '+tr(p.count+' 个完整轮次',usageTurns(p.count)+' with complete data')+dateLabel)+
   '<div class="tm-split" aria-hidden="true"><i style="width:'+pct+'%"></i><i style="width:'+(p.fresh?100-pct:0)+'%"></i></div>'+
   '<div class="tm-line"><span class="tm-chip"><i></i>'+tr('未缓存输入','Uncached input')+' <b>'+num(p.inputs)+'</b></span><span class="tm-chip"><i></i>'+tr('输出','Output')+' <b>'+num(p.output)+'</b></span><span class="tm-right">'+small(tr('另有缓存输入 ','Additional cached input ')+concise(p.cached))+'</span></div>';
 }else view+=empty(tr('该时段没有可核对的完整轮次。可切到「全部」或读取一条对话。','No complete turns in this period. Select All or load a chat.'));
 view+=meta(tr('仅统计已选报告，按对话和轮次去重。','Each chat and turn in the selected reports counts once. ')+(p?.unknown?tr('另有 '+p.unknown+' 轮缺少时间或完整用量，未计入。','Excluded '+usageTurns(p.unknown)+' with missing timestamps or counts. '):'')+tr('不代表账单或全部账号用量。','These figures do not represent your bill or total account usage.'))+'</section>';
 /*LOCAL_ONLY*/
 if(!inline&&data.live)view='<section class="ah-card mt-trial" data-monitor>'+monitorBody()+'</section>'+view;
 /*END_LOCAL*/
 if(data.demo)return view;
/*HOST_ONLY*/
 return view+(data.imports.length||draftFile?externalView():btn('choosefile',tr('导入其他工具用量','Import usage from another tool'))+'<input type="file" hidden accept=".json,application/json" data-file>');/*END_HOST*/

}
function clarificationView(){
 return data.live?intentBox():meta(tr('打开本机交互版后，输入一句话即可确认任务内容。','Open the local board and enter a sentence to clarify your task.'));
}
function customKindsPanel(){
 if(!data.live)return '';
 const kinds=intentKinds().filter(k=>!reviewKinds.includes(k));
 return '<details class="pref-new"><summary>'+tr('自定义任务类型','Custom task types')+(kinds.length?' · '+kinds.length:'')+'</summary>'+
  '<form data-new-kind><input class="ah-input" aria-label="'+tr('新任务类型','New task type')+'" placeholder="'+tr('例如 周报整理','e.g. Weekly report')+'" name="kind" required maxlength="24"><button class="ah-action ah-go" type="submit">'+tr('添加','Add')+'</button></form>'+
  kinds.map(k=>'<div class="tm-line" data-kind-row="'+esc(k)+'"><strong class="ah-fill">'+esc(data.demo?uiText(k):k)+'</strong>'+btn('pref-remove',tr('移除','Remove'),'ah-link')+'</div>').join('')+'</details>';
}
/*HOST_ONLY*/
function readingBlock(record){
 const fields=[['inputs',tr('输入','Input')],['output',tr('输出','Output')],['cached',tr('缓存读取','Cache reads')],['write',tr('缓存写入','Cache writes')],['thoughts',tr('思考','Reasoning')],['total',tr('来源总计','Source total')]];
 return record.rows.map(row=>'<div class="tm-caption"><b>'+esc(row.model||tr('模型未标注','Unspecified model'))+'</b>　'+fields.filter(([k])=>row[k]!=null).map(([k,label])=>label+' '+num(row[k])).join(' · ')+'</div>').join('');
}
function externalView(){
 const picker=data.live?btn('choosefile',tr('导入用量 JSON','Import usage JSON'))+'<input type="file" hidden accept=".json,application/json" data-file>':small(tr('交互版支持导入','The local board supports imports.'));
 let html=bar(tr('外部快照','External snapshots'),picker)+btn('multi',tr('按任务记录用量与评价','Record usage and feedback by task'))+
 '<div class="tm-caption">'+tr('仅导入本机选中的单份 JSON。不同来源的缓存与输出口径各异，快照分开查看。','Choose one local JSON file at a time. Each source counts cache and output differently, so snapshots stay separate.')+'</div>';
 if(draftFile)html+='<div class="tm-panel"><strong>'+tr('核对来源 · ','Verify source · ')+esc(providerNames[draftFile.fields.source])+'</strong>'+readingBlock(draftFile.fields)+
 small(tr('只保存来源、模型、用量、导入时间和文件摘要。若来源不符请取消。','Only the source, model, usage, import time and file digest will be saved. Cancel if the source is incorrect.'))+'<div class="ah-cta">'+btn('importfile',tr('确认导入','Confirm import'),'ah-go')+btn('cancelimport',tr('取消','Cancel'))+'</div></div>';
 html+='<div class="tm-source">'+Object.entries(providerNames).map(([id,name])=>{
  const n=data.imports.filter(r=>r.source===id).length;
  return '<div>'+name+small(n?tr('已导入 '+n+' 份','Imported '+n):tr('支持 JSON 导入','JSON import supported'))+'</div>';
 }).join('')+'</div>';
 if(data.imports.length)html+=meta(tr('最近 30 份独立快照 · 时间为导入时间。','Up to 30 recent snapshots, shown by import time.'));
 return html+data.imports.map((r,i)=>'<div class="tm-row"><div class="ah-fill"><strong>'+esc(providerNames[r.source])+'</strong> '+small(when(r.saved))+readingBlock(r)+'</div>'+(data.live?btn('deleteimport',tr('移除','Remove'),'',tmAttr(i)):'')+'</div>').join('');
}
async function chooseUsage(file){
 if(!file||!data.live)return;
 draftFile=null;
 /*LOCAL_ONLY*/
 try{
  if(file.size>8*1024*1024)throw new Error(tr('请选择小于 8 MiB 的单个 JSON 文件。','Select one JSON file up to 8 MiB.'));
  const bytes=await file.arrayBuffer();
  const fields=extractUsage(JSON.parse(new TextDecoder().decode(bytes)));
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  draftFile={key:Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join(''),fields};
  notice(tr('请核对用量和来源，确认后才会写入。','Review the usage and source before confirming the import.'));
 }catch(e){notice(e instanceof SyntaxError?tr('无法解析 JSON，请使用单条完整结果。','Invalid JSON. Choose a file with one complete result.'):uiText(e.message)||tr('无法读取所选文件。','Could not read the selected file.'))}
 render();
 /*END_LOCAL*/
}
/*END_HOST*/
function hubChange(t){
/*HOST_ONLY*/
 if(t.matches('[data-file]')){chooseUsage(t.files[0]);return true}
/*END_HOST*/
 return false;
}
const renderHub=()=>{render();remember()};
async function hubAction(op,b,i){
 /*LOCAL_ONLY*/
 if(op==='sync-turns'){await syncTurns();return}
 /*END_LOCAL*/
 if(op==='hub'){
  state.view=hubPages[i];
  if(state.view==='models')resetReview();
  if(state.view!=='multi')delete state.seed;
 }else if(op==='period'){
  state.period=periodKeys[i];
 /*HOST_ONLY*/
}else if(op==='choosefile'){
  el.querySelector('[data-file]').click();return;
 }else if(op==='cancelimport'){
  draftFile=null;
 }else if(op==='importfile'&&draftFile){
  if(!await write('import',draftFile.key,draftFile.fields))return;
  draftFile=null;
 }else if(op==='deleteimport'){
  if(!window.confirm(tr('移除此条已导入的计数快照？不会修改原始文件。','Remove this usage snapshot? The original file will remain unchanged.')))return;
  if(!await write('remove_import',data.imports[i].key))return;/*END_HOST*/

 }
 renderHub();
}
