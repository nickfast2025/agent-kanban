'use strict';
const localized = require('./test-locales.cjs').localized;
const test = require('node:test');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const dir = path.join(__dirname, '..', 'plugins', 'agent-kanban', 'skills', 'agent-kanban');
const scripts = ['token-panel.js','intent.js'].map(file=>fs.readFileSync(path.join(dir,'assets',file),'utf8'));
const {intentMatches, intentDraft} = localized('data',scripts.join('\n')+
 '\nreturn {intentMatches,intentDraft};')({});
const custom = ['周报整理','月报整理','会议纪要整理','C++优化'];
const rules = JSON.parse(execFileSync(process.platform==='win32'?'python':'python3',
 ['-B','-c','import json,sys,task_intent;print(json.dumps([task_intent.rules([]),task_intent.rules(json.load(sys.stdin))]))'],
 {input:JSON.stringify(custom),cwd:path.join(dir,'scripts'),encoding:'utf8',env:{...process.env,PYTHONUTF8:'1'}}));
const match = text=>intentMatches(text,rules[1]);
test('custom weekly requests require a saved type and accept casual language',()=>{
 for(const text of ['周报弄一下','帮我整理这周的周报','总结一下这星期','老规矩，出周报','把这周干的活汇总一下','整理下这周的工作']){
  assert.deepEqual(intentMatches(text,rules[0]),[]);
  assert.deepEqual(match(text),['周报整理']);
 }
});
test('negative and meta requests, ambiguous tasks and unknown inputs',()=>{
 for(const text of ['周报不用了','别写周报','今天先不写周报','周报别管','看看project','这个周报功能怎么用','如果输入周报','这周报销','这周报错','周报模板','你好','']){
  assert.deepEqual(match(text),[],text);
 }
 assert.deepEqual(match('周报和备份').sort(),['周报整理','备份'].sort());
 assert.deepEqual(match('月报和周报'),['周报整理','月报整理']);
});
test('other labels are literal, matching respects casing and punctuation',()=>{
 assert.deepEqual(match('刷新一下 SampleRepo 的 ＰＲ #42'),['PR刷新']);
 assert.deepEqual(match('会议纪要弄一下'),['会议纪要整理']);
 assert.deepEqual(match('优化一下C++'),['C++优化']);
 assert.deepEqual(match('CCC'),[]);
});
test('clarification copies only the task and confirmed scope',()=>{
 const text=intentDraft('周报弄一下','周报整理');
 assert.match(text,/下周计划/);
 assert.doesNotMatch(text,/深度模式|均衡|沿用|交叉核对|模型|档位/);
 assert.deepEqual(match(text),[]);
 const edit=intentDraft('周报弄一下','周报整理','只写本周进展');
 assert.match(edit,/只写本周进展/);
 assert.doesNotMatch(edit,/下周计划/);
});
test('the old preferences link renders only clarification, even with saved history',()=>{
 const files=['token-panel.js','multi.js','intent.js'];
 const script=files.map(f=>fs.readFileSync(path.join(dir,'assets',f),'utf8')).join('\n');
 const stub=`const esc=String,ico=()=>'',btn=(op,label)=>label,bar=(title,body)=>title+body,
  small=String,meta=String;`;
 const data={live:true,ratings:{preferences:[{kind:'周报整理'}],history:[{title:'old'}]},
  strategies:{周报整理:{model:'pro',effort:'high'}},trial:{rows:{codex:{}}}};
 const api=localized('data','state',stub+script+';return {clarificationView,multiView};')(data,{});
 const clarify=api.clarificationView();
 assert.match(clarify,/data-intent-title/);
 assert.match(clarify,/周报弄一下/);
 assert.doesNotMatch(clarify,/最近评价|偏好|建议|data-strategy|<select|<form/);
 const multi=api.multiView();
 assert.match(multi,/同步结果/);
 assert.doesNotMatch(multi,/同题对比|更多设置|生成复查指令|<form|data-intent-title|mt-mode/);
});
