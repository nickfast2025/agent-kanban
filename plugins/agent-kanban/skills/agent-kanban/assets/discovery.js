// Discovery is a local index over titles and existing turn labels. It never opens chats.
const discovery=(()=>{
 const norm=s=>s.trim().toLowerCase();
 const generic=new Set(('codex github chatgpt claude update review check error debug start merge branch issue issues request pull windows model agent project create change improve with from this that about build using release latest test tests setup help status work search code codebase steps notes readme chat conversation summary draft report planning plan travel trip user data file files other next new recent untitled continue '+
  '未命名对话 新对话 新聊天 对话窗口 代码审查 代码评审 分析一下 帮我看看 问题排查 最新进展 项目进展 进度更新 解决方案 测试验证 使用说明 模型切换 继续 其他').split(' '));
 function usable(s){
  return s.length>=2&&s.length<=24&&!generic.has(norm(s))&&/[\p{L}]/u.test(s)&&
   /^[\p{L}\p{N}_][\p{L}\p{N}_ +.-]*$/u.test(s)&&
   !/^(?:__proto__$|constructor$|prototype$|sk-|ghp_|github_pat_|akia|aiza)/i.test(s);
 }
 function titleTerms(title){
  // Only standalone words or recognizable Chinese subjects. Avoid arbitrary shared substrings.
  const words=title.slice(0,120).match(/[A-Za-z][A-Za-z0-9_.+-]{3,}|[\u3400-\u9fff]{3,}/g)||[];
  return words.map(w=>w.replace(/^(?:帮我|请|继续|检查|更新|整理|查看|分析|修复|优化|关于|讨论|规划|安排)+/,'')
   .replace(/^([\u3400-\u9fff]{2,5})(?:旅行|旅游|行程|机票|酒店|景点|自由行)(?:攻略|安排|计划)?$/,'$1旅行')
   .replace(/(?:的)?(?:方案|问题|计划|安排|攻略|进度|总结|预算|清单|机票|酒店|景点|更新|测试|复盘|开发|设计|检查|修复|优化|讨论|分析|跟进|排查|需求|进展|记录|准备|[.])$/,''))
   .filter(w=>w.length>=3&&usable(w));
 }
 function mentions(text,name){
  const s=norm(text||''),word=norm(name);
  if(!word)return false;
  if(/[\u3400-\u9fff]/.test(word))return s.includes(word);
  return new RegExp('(?:^|[^a-z0-9_])'+word.replace(/[.*+?^$()|[\]\\]/g,'\\$&')+'(?![a-z0-9_])').test(s);
 }
 const keyOf=t=>t.name.split(' · ')[0].trim();
 function find(data,ignored){
  const groups=new Map(),topics=data.topics||[];
  const prior=topics.map(t=>({t,name:keyOf(t),links:new Map()}));
  for(const {t,links} of prior)for(const part of t.parts){
   if(!links.has(part.thread))links.set(part.thread,new Set());
   for(const n of part.indexes)links.get(part.thread).add(n);
  }
  function add(name,id,index){
   if(!usable(name))return;
   const key=norm(name);
   if(!groups.has(key))groups.set(key,{name,windows:new Map()});
   const windows=groups.get(key).windows;
   if(!windows.has(id))windows.set(id,new Set());
   if(index)windows.get(id).add(index);
  }
  for(const c of data.recent){
   const report=data.reports[c.id];
   const title=c.title||'';
   for(const term of titleTerms(title))add(term,c.id);
   for(const {name} of prior)if(usable(name)&&mentions(title,name))add(name,c.id);
   for(const r of report?.timeline||[]){
    const hint=report.topicHints?.[r.index]||report.examples?.[r.index]?.topic;
    if(r.status==='completed'&&hint)add(hint,c.id,r.index);
   }
  }
  const list=[];
  for(const [key,g] of groups){
   const exact=prior.find(o=>norm(o.name)===key);
   // One chat may already belong to a long-running topic, even if its title changed.
   for(const [id,refs] of exact?.links||[])if(data.recent.some(c=>c.id===id)){
    if(!g.windows.has(id))g.windows.set(id,new Set());
    for(const n of refs)g.windows.get(id).add(n);
   }
   if(g.windows.size<2||ignored?.has(key))continue;
   let best=exact,score=0,covered=false;
   for(const o of prior){
    let matches=0,all=true;
    for(const [id,indexes] of g.windows){
     const linked=o.links.get(id);
     if(!linked){all=false;continue}
     if(!indexes.size){matches++;continue}
     for(const n of indexes)if(linked.has(n))matches++;else all=false;
    }
    if(all){covered=true;break}
    if(!exact&&matches>score){score=matches;best=o}
   }
   if(covered)continue;
   const strong=[...g.windows.values()].filter(set=>set.size).length;
   // Sharing a window is not enough to choose a destination for unrelated subjects.
   const overlap=best&&[...g.windows].some(([id,nums])=>[...nums].some(n=>best.links.get(id)?.has(n)));
   const dest=exact||(overlap?best:null);
   const pending=[...g.windows].reduce((sum,[id,nums])=>
    sum+[...nums].filter(n=>!dest?.links.get(id)?.has(n)).length,0);
   list.push({...g,key,target:dest?.t.key||'new',pending,priority:(exact?10:0)+strong});
  }
  return list.sort((a,b)=>b.priority-a.priority||b.windows.size-a.windows.size||b.name.length-a.name.length);
 }
 return {find,mentions};
})();
