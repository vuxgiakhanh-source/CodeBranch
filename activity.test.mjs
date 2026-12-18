import test from 'node:test'
import assert from 'node:assert/strict'
import {activityTree,scopeLiveActivity} from './activity.mjs'

const now=Date.now()
const agent='Codex › Nova'
const call={agent,time:new Date(now).toISOString(),id:'call',label:'Đọc tệp',state:'Đã gọi',file:'a.ts'}
const draw=(events,level=1,changes=[],folds=new Map())=>activityTree({session:'1',agents:['Codex',agent],events,changes},level,folds,now)

test('live map keeps the current Codex session by default and preserves other sources in history',()=>{
 const other={...call,agent:'Claude Code · old'}
 const independent={...call,agent:'Codex · another-session'}
 const state={session:'1',currentAgents:['Codex',agent],agents:['Codex',agent,other.agent,independent.agent],
   events:[other,independent,call],changes:[{codex:true},{agent:other.agent}],runs:[{id:'previous-run'}]}
 const scoped=scopeLiveActivity(state)
 assert.deepEqual(scoped.agents,['Codex',agent])
 assert.deepEqual(scoped.events,[call])
 assert.deepEqual(scoped.changes,[{codex:true}])
 assert.equal(scoped.runs,state.runs)
 assert.equal(scopeLiveActivity(state,true),state)
 assert.equal(scopeLiveActivity({...state,currentAgents:[]}).events,state.events)
})

test('three levels retain parent-child hierarchy',()=>{
 const overview=draw([call],0)
 assert.equal(overview.length,3)
 assert.equal(overview[2].parent,overview[1].id)
 assert.equal(draw([call]).length,4)
 const detailed=draw([call],2)
 assert.equal(detailed[4].parent,detailed[3].id)
 assert.equal(detailed[4].label,'a.ts')
 assert.ok(detailed.every(n=>n.active))
})
test('missing output times out without implying success',()=>{
 const old={...call,time:new Date(now-130000).toISOString()}
 assert.equal(draw([old]).at(-1).tone,'idle')
 assert.equal(draw([old])[0].active,false)
 assert.equal(draw([{...call,state:'Đã phản hồi'}]).at(-1).tone,'read')
 assert.equal(draw([{...call,state:'Đã phản hồi',exit:1}]).at(-1).tone,'error')
})
test('completed turns collapse and can be reopened',()=>{
 const done={...call,state:'Đã phản hồi',exit:0}
 const end={agent,time:call.time,lifecycle:'task_complete',label:'Kết thúc lượt'}
 assert.equal(draw([end,done]).length,4)
 assert.equal(draw([end,done],1,[],new Map([[agent,false]])).at(-1).tone,'done')
})
test('ambiguous revisions stay separate and expose diff only in detail',()=>{
 const edit={agent,ambiguous:true,time:now/1000,action:'Sửa',name:'f',file:'a.py',diff:'@@\n+return 2'}
 const nodes=draw([call],2,[edit])
 assert.ok(nodes.some(n=>n.label==='Nhiều nguồn'))
 assert.equal(nodes.at(-1).subtitle,'+return 2')
 assert.equal(nodes.length,new Set(nodes.map(n=>n.id)).size)
})

test('failures remain visible after folding until the same test passes',()=>{
 const end={agent,time:call.time,lifecycle:'task_complete',label:'Kết thúc lượt'}
 const failed={...call,role:'backend',test:'pytest',exit:1,state:'Đã phản hồi'}
 const nodes=draw([end,failed])
 assert.equal(nodes[2].area,'Máy chủ')
 assert.match(nodes[2].summary,/Còn lỗi/)
 assert.ok(nodes.some(n=>n.tone==='error'))
 const passed={...failed,id:'again',exit:0}
 assert.ok(!draw([end,passed,failed]).some(n=>n.tone==='error'))
})

import {parseDiff,explainPart} from './activity.mjs'
test('steps, agents and tabs explain different aspects',()=>{
 const items=[call,{...call,id:'2',label:'Tìm trong mã'}]
 const kinds=['graph','timeline','tests','files','logs','agent','execution','session','file','step']
 assert.equal(new Set(kinds.map(k=>explainPart(k,items,call,{name:agent}).text)).size,kinds.length)
 assert.match(explainPart('tests',[],null).text,/Chưa có/)
})
test('diff rows retain indentation and both line numbers',()=>{
 const rows=parseDiff('--- Trước\n+++ Sau\n@@ -20,1 +20,1 @@\n-  old\n+  new')
 assert.equal(rows[0].before,20)
 assert.equal(rows[1].after,20)
 assert.equal(rows[1].code,'  new')
})

import {argumentChanges,journalCopy} from './activity.mjs'
test('summarize changed defaults and added inputs from archived headers',()=>{
 const e={action:'Sửa',name:'list_users',diff:'@@ -1,1 +1,1 @@\n-def list_users(limit: int = 10):\n+def list_users(limit: int = 20, page=1):'}
 assert.deepEqual(argumentChanges(e),[['Đổi','limit · int · mặc định 10 → int · mặc định 20'],['Thêm','page · mặc định 1']])
 assert.match(journalCopy(e)[2],/20/)
 assert.deepEqual(argumentChanges({...e,diff:'@@ -8 +8 @@\n-list_users(1)\n+list_users(2)'}),[])
})
test('journal distinguishes reading and editing',()=>{
 assert.equal(journalCopy({label:'Đọc tệp',file:'auth/change_password/service.py'})[1],'Xem cách xử lý đổi mật khẩu')
 assert.equal(journalCopy({document:true,topic:'Giải thích hàm'})[1],'Bổ sung mục “Giải thích hàm”')
})

import {fileJourney} from './activity.mjs'
test('keep revisits and multi-file requests in order within a task',()=>{
 const items=[{time:3,file:'a',task:'t'},{time:2,patchFiles:['b','c'],task:'t'},{time:1,file:'a',task:'t'},{file:'private',outside:true,task:'t'},{file:'other',task:'u'}]
 assert.deepEqual(fileJourney(items,items[0],false).map(r=>r.file),['a','b','c','a'])
})

test('runtime edges use caller identity, not order or function names',()=>{
 const events=[1,2,3,4].map(order=>({runtime:true,id:String(order),order,time:1,file:order===3?'b.py':'a.py',fn:'run',parentCall:[null,null,'1','2','1'][order]}))
 const nodes=activityTree({events,changes:[],agents:[]},1,new Map())
 assert.deepEqual(nodes.map(n=>n.parent),[undefined,'call-1','call-2','call-1'])
 assert.equal(nodes[2].event.crossFile,true)
})

test('single agent sequence orders actions and keeps failures visible when replaying',()=>{
 const events=[{...call,id:'late',time:20,exit:0,label:'Run'}, {...call,id:'early',time:10,exit:1}, {...call,time:21,lifecycle:'task_complete'}]
 const data={studio:true,replay:true,agents:[agent],events,changes:[]}
 const nodes=activityTree(data,1,new Map(),now)
 assert.deepEqual(nodes.map(n=>n.kind),['agent','step','step'])
 assert.deepEqual(nodes.slice(1).map(n=>n.event.id),['early','late'])
 assert.equal(nodes[2].parent,nodes[1].id)
 assert.equal(nodes[1].tone,'error')
 assert.equal(activityTree(data,1,new Map([[agent,true]]),now).length,1)
})

test('a session with no operations still renders its header',()=>{
 const data={studio:true,agents:[agent],events:[{...call,lifecycle:'task_complete'}],changes:[]}
 const nodes=activityTree(data,1,new Map(),now)
 assert.equal(nodes.length,1)
 assert.equal(nodes[0].subtitle,nodes[0].summary)
})

test('a multi-file edit fans out and rejoins before the next action',()=>{
 const patch={...call,id:'patch',patchFiles:['src/a.ts','test/a.ts'],time:1}
 const data={studio:true,agents:[agent],events:[patch,{...call,time:2}],changes:[]}
 const nodes=activityTree(data,1,new Map(),now)
 const [header,step,a,b,next]=nodes
 assert.equal(step.parent,header.id)
 assert.deepEqual([a.parent,b.parent],[step.id,step.id])
 assert.ok(a.x+a.width<b.x && step.y<a.y && a.y===b.y && next.y>b.y)
 assert.deepEqual(next.sources,[a.id,b.id])
 const compact=activityTree(data,1,new Map([[step.id+'/files',false]]),now)
 assert.deepEqual(compact.at(-1).sources,[step.id])
})
test('each agent has a separate chronological lane',()=>{
 const data={studio:true,agents:['Codex',agent],events:[call,{...call,agent:'Codex'}],changes:[]}
 const nodes=activityTree(data,1,new Map(),now)
 const child=nodes.find(n=>n.name===agent)
 const own=nodes.find(n=>n.event?.agent==='Codex')
 assert.equal(child.parent,own.parent)
 assert.ok(child.x>=own.x+own.width)
 assert.equal(nodes.find(n=>n.event===call).parent,child.id)
})
test('expanded agent shows the complete sequence',()=>{
 const events=Array.from({length:12},(_,i)=>({...call,time:i+1,id:i}))
 const data={studio:true,agents:[agent],events,changes:[]}
 const [header]=activityTree(data,1,new Map(),now)
 assert.equal(header.canExpand,true)
 const expanded=activityTree(data,1,new Map([[header.id+'/all',true]]),now)
 assert.deepEqual(expanded.slice(1).map(n=>n.event.id),events.map(e=>e.id))
})
test('interleaved calls keep children below the correct parent, collapse only their descendants',()=>{
 const events=[1,2,3,4].map(order=>({runtime:true,id:String(order),order,time:1,file:'a.py',fn:'run',parentCall:[null,null,'1','1','2'][order]}))
 const data={events,changes:[],agents:[]}
 const [root,a,b,c]=activityTree(data,1,new Map())
 assert.ok(a.x===b.x && a.x>root.x && a.y>root.y && c.y>a.y && c.x>a.x && b.y>c.y)
 assert.equal(b.railStart,a.y+32)
 assert.deepEqual(activityTree(data,1,new Map([[a.id,true]])).map(n=>n.id),[root.id,a.id,b.id])
})

test('wide call trees keep distinct rows and route edges outside descendant cards',()=>{
 const events=Array.from({length:56},(_,i)=>({runtime:true,id:String(i),order:i+1,time:1,file:'a.py',fn:'run',
   parentCall:i%20===0?null:String(i-i%20)}))
 for(const viewportWidth of [820,1280,1900]){
   const nodes=activityTree({events,changes:[],agents:[],viewportWidth},1,new Map())
   for(const a of nodes){
     assert.ok(a.x+a.width<=viewportWidth && a.width>=288)
     for(const b of nodes)if(a!==b)
       assert.ok(a.x+a.width<=b.x||b.x+b.width<=a.x||Math.abs(a.y-b.y)>=64)
   }
 }
})

import {executionGroups} from './activity.mjs'
test('overview separates independent uploads, consecutive hashes and repeat checks',()=>{
 const calls=['upload','process','read_rows','validate','hash_password','hash_password','validate','insert','upload','process','validate'].map((fn,i)=>({
   runtime:true,id:i+1,order:i+1,fn,file:'students/teacher/imports/router.py',parentCall:[null,1,2,2,2,2,2,2,null,9,10][i]
 }))
 const [a,b]=executionGroups(calls.reverse())
 assert.deepEqual(a.steps.map(s=>s.calls.length),[1,1,2,1,1])
 assert.notEqual(a.steps[1].label,a.steps[3].label)
 assert.notEqual(a.outcome,b.outcome)
 assert.equal(b.calls.length,3)
})
import {inspectTrace} from './activity.mjs'
test('trace distinguishes observed calls, static edges and same-task evidence',()=>{
 const a={runtime:true,id:1,file:'a.py',fn:'entry',line:1}
 const b={runtime:true,id:2,file:'b.py',fn:'save',line:4,parentCall:1}
 const index={rows:[['a.py','entry',1],['b.py','save',4]],calls:[[0,1,2]]}
 assert.deepEqual(inspectTrace([a,b],b,index).before,[a])
 const edit={action:'Sửa',file:'b.py',name:'save',agent:'A',task:'one'}
 const result=inspectTrace([edit,{agent:'A',task:'two',test:'pytest'}],edit,index)
 assert.equal(result.related[0].fn,'entry')
 assert.equal(result.tests.length,0)
 assert.equal(result.before.length,0)
})

import {taskItems,syncObservation,matchingCalls,evidence} from './activity.mjs'
test('live updates retain pinned events and separate agents, runs and revisions',()=>{
 const base={agent:'A',run:'one',task:'t',id:'call',file:'x.py',state:'Đã gọi'}
 const result={...base,state:'Đã phản hồi'}
 const other={...base,agent:'B',test:'bad',exit:1}
 const session={...base,run:'two'}
 const items=[other,session,result]
 assert.equal(syncObservation(items,base,false),result)
 assert.equal(syncObservation(items,base,true),other)
 assert.equal(syncObservation([other],base,false),base)
 assert.deepEqual(taskItems(items,result),[result])
 assert.equal(inspectTrace(items,result,{rows:[]}).tests.length,0)
 assert.deepEqual(taskItems(items,{...result,ambiguous:true}),[])
 assert.match(evidence(items,result),/Chưa kiểm chứng/)
 assert.match(evidence(items,other),/1 lỗi/)
})
test('live follow retains the last change across completed read-only turns',()=>{
 const write={agent:'Codex',run:'edit',task:'edit',file:'PROJECT_CONTEXT.md',label:'Yêu cầu sửa tệp'}
 const read={agent:'Codex',run:'read',task:'read',file:write.file,label:'Đọc tệp'}
 const finished={...read,id:'finished',lifecycle:'task_complete'}
 const started={...read,id:'started',lifecycle:'task_started'}
 assert.equal(syncObservation([finished,read,started,write],null,true),write)
 assert.equal(syncObservation([read,started,write],null,true),read)
 assert.equal(syncObservation([finished,read,write],read,false),read)
})
test('bidirectional matching requires explicit run, file version and qualified name',()=>{
 const edit={agent:'A',run:'one',task:'t',action:'Sửa',owner:'Repo',name:'save',file:'x.py',fileVersion:'v1'}
 const call={runtime:true,id:1,qualified:'Repo.save',fn:'save',file:'src/x.py',aiRun:'one',fileVersion:'v1'}
 const second={...call,id:2}
 const variants=[{ambiguous:true},{outside:true},{aiRun:'two'},{aiRun:null},{fileVersion:'v2'},{qualified:'Other.save'},{file:'src/y.py'}]
 assert.deepEqual(matchingCalls(edit,[call,second,...variants.map(v=>({...call,...v}))],'src/'),[call,second])
 assert.deepEqual(matchingCalls(call,[edit,{...edit,ambiguous:true}],'src/'),[edit])
 assert.deepEqual(matchingCalls({...call,fileVersion:null},[edit],'src/'),[])
})
test('a selected older edit stays visible after more than five new actions',()=>{
 const events=Array.from({length:12},(_,i)=>({time:i,id:String(i),agent:'A',task:'a',label:'Đọc tệp',file:'a.py'}))
 const nodes=activityTree({agents:['A'],events,changes:[],studio:true,selection:events[0]},1,new Map())
 assert.ok(nodes.some(n=>n.event===events[0]))
})

test('runtime selection shows only the active upload and keeps all calls available for navigation',()=>{
 const events=['upload','read_rows','upload','process','read_rows','insert'].map((fn,i)=>({
   id:i+1,order:i+1,runtime:true,fn,file:'students/teacher/imports/router.py',parentCall:[null,1,null,3,4,4][i]
 }))
 const tree=selection=>activityTree({events,changes:[],agents:[],selection,viewportWidth:1800},1,new Map())
 assert.deepEqual(tree(events[1]).map(n=>n.event.order),[1,2])
 const calls=tree(events[5])
 assert.deepEqual(calls.map(n=>n.event.order),[3,4,5,6])
 assert.equal(calls[0].items.length,6)
 assert.equal(calls[3].stageLabel,'Ghi danh sách học sinh')
 assert.ok(calls[3].y>calls[2].y&&calls[3].x===calls[2].x)
})
test('business labels distinguish root output, hidden values and missing evidence',()=>{
 const call={runtime:true,fn:'python_contract',file:'evidence.py',id:'a',order:1,result:'dict · 5 phần tử'}
 const child={...call,fn:'visit',id:'b',parentCall:'a',order:2,result:'None'}
 const [g]=executionGroups([call,child])
 assert.equal(g.steps[0].label,'Duyệt cây cú pháp')
 assert.equal(g.outcome,'Trả về 5 phần tử')
 for(const [result,label] of [['None','Trả về None'],['•••','Đã trả về'],[undefined,'Chưa ghi nhận đầu ra']]){
   assert.equal(executionGroups([{...call,result}])[0].outcome,label)
 }
 assert.equal(executionGroups([{...call,failed:true}])[0].outcome,'Có ngoại lệ')
})
test('compact JavaScript steps stay within one task and expand without losing operations',()=>{
 const events=Array.from({length:8},(_,i)=>({...call,id:'js'+i,time:i+1,task:i<3?'a':'b',run:'one',label:'Chạy tác vụ JavaScript',file:null,state:'Đã phản hồi',exit:0}))
 const data={studio:true,agents:[agent],events,changes:[]}
 const nodes=activityTree(data,1,new Map(),now)
 assert.deepEqual(nodes.slice(1).map(n=>n.repeat),[3,5])
 assert.equal(activityTree(data,1,new Map([[nodes[0].id+'/all',true]]),now).length,9)
})
