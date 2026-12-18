import test from 'node:test'
import assert from 'node:assert/strict'
import {compareTrial,trialBaseline,pairLabel,pairGroups,pairDetail} from './web-comparison.mjs'

test('group paired cases by outcome, never count a single run as a regression',()=>{
 assert.deepEqual(pairGroups([{newIssue:true}]),[])
 const rows=['stable','unknown','existing','regression','stable','recovered'].map(comparison=>({comparison}))
 assert.deepEqual(pairGroups(rows).map(g=>[g.id,g.count]),[
   ['regression',1],['existing',1],['unknown',1],['recovered',1],['stable',2]])
 const row={comparison:'regression',sameData:true,before:{limits:[]},limits:[],issues:['Tràn ngang'],overflow:260}
 assert.match(pairDetail(row),/Trước 0 px → Sau 260 px/)
 assert.match(pairDetail({...row,steps:[{state:'error',label:'Nộp bài'}]}),/Bước 1 · Nộp bài/)
 assert.match(pairDetail({...row,limits:['Cần đăng nhập']}),/Bản sau · Cần đăng nhập/)
 assert.match(pairDetail({...row,sameData:false}),/Chưa khớp/)
})

test('reconstructed comparisons distinguish previous runs and unmatched data',()=>{
 assert.equal(pairLabel({newIssue:true}),'')
 assert.equal(pairLabel({comparison:'regression',sameData:true}),'Trước đạt, sau lỗi')
 assert.equal(pairLabel({comparison:'unknown',sameData:false}),'Chưa khớp dữ liệu thử')
 assert.equal(pairLabel({comparison:'existing',sameData:true}),'Cả hai bản cùng lỗi')
})

test('related checks compare the same action at the same width and flag vanished coverage',()=>{
 const step={label:'Details',related:true,state:'ok'}
 const row={path:'/orders',width:390,issues:[],limits:[],steps:[step]}
 const prior=trialBaseline([row])
 const failed={...row,issues:['broken'],steps:[{...step,state:'error'}]}
 assert.equal(compareTrial([failed],prior)[0].newIssue,true)
 assert.equal(compareTrial([{...failed,width:1280}],prior)[0].newIssue,undefined)
 assert.equal(compareTrial([{...failed,steps:[{...step,state:'error',label:'Other'}]}],prior)[0].newIssue,false)
 assert.match(compareTrial([{...row,steps:[]}],prior)[0].limits[0],/Details/)
})
import {callChanges,turnProgress,changeStory,flowFiles,liveHits,backendCall,backendGaps,backendLocations,backendOutline,backendRoute,pageOutline,latestLiveWrite,locateWork,projectWrites,turnImpact,stepDiffs} from './flow-work.mjs'
const f={file:'a/page.tsx',api:{file:'a/service.ts'},edges:[{target:'a/new.ts',fresh:true}],hashes:{'a/new.ts':'sha'}}
const e={agent:'A',run:'r',task:'t',file:'a/new.ts',state:'Đã gọi',time:100,label:'Đọc tệp'}
test('step shows only the saved diff for the selected file and version in the same task',()=>{
 const step={analysisFlow:f,files:['a/new.ts','a/service.ts'],sourceFile:'a/new.ts'}
 const saved={...e,file:'new.ts',action:'Sửa',fileVersion:'sha',diff:'-old\n+new'}
 const wrongFile={...saved,file:'service.ts',patchFiles:['a/new.ts']}
 const rows=[saved,{...saved,fileVersion:'older'},{...saved,agent:'B'},{...saved,run:'other'},wrongFile]
 assert.deepEqual(stepDiffs(step,rows,e,'a/'),[{path:'a/new.ts',e:saved,active:false,verb:'Đã lưu'}])
 assert.deepEqual(stepDiffs({...step,sourceFile:'a/service.ts'},rows,e,'a/'),[])
})
test('only related imports in current agent, task and run',()=>{
 const rows=[e,{...e,agent:'B'},{...e,run:'other'},{...e,task:'other'},{...e,ambiguous:true},{...e,file:'b/new.ts'}]
 const result=locateWork([f],rows,e,'',101000)
 assert.equal(result.matches[0].length,1)
 assert.equal(result.matches[0][0].active,true)
 assert.equal(locateWork([f],[{...e,lifecycle:'task_complete'},e],e,'',101000).matches[0][0].active,false)
})
test('shared file is ambiguous, saved edits require matching revision',()=>{
 const edit={...e,action:'Sửa',fileVersion:'sha'}
 const other={...edit,agent:'B',fileVersion:'other'}
 assert.deepEqual(locateWork([f,f],[edit,other],edit).candidates,[0,1])
 assert.deepEqual(locateWork([f],[edit,other],other).candidates,[])
 assert.deepEqual(locateWork([f],[{...edit,fileVersion:undefined}],edit).candidates,[])
})
test('live follows the latest write and keeps all paths in one patch',()=>{
 const write={...e,label:'apply_patch',patchFiles:['a/new.ts','b/new.ts']}
 const read={...e,time:101}
 const other={...f,file:'b/page.tsx',edges:[{target:'b/new.ts'}]}
 assert.equal(latestLiveWrite([read,write],102000),write)
 assert.deepEqual(locateWork([f,other],[read,write],write,'',102000).candidates,[0,1])
 const unmapped={...write,time:102,file:'c/page.tsx',patchFiles:['c/page.tsx']}
 assert.equal(latestLiveWrite([unmapped,write],103000),unmapped)
 assert.deepEqual(locateWork([f],[unmapped,write],unmapped,'',103000).candidates,[])
 assert.equal(latestLiveWrite([read,write,{...write,lifecycle:'task_complete'}],103000),null)
})

test('shows AI writes without a diagram or turn and stops animation after saving',()=>{
 const write={...e,task:null,run:null,label:'Yêu cầu sửa tệp'}
 const saved={...write,time:101,label:'Đã lưu tệp'}
 const other={...write,file:'other.py',agent:'B'}
 const disk={...write,file:'disk.py',agent:null,action:'Sửa'}
 assert.deepEqual(projectWrites([write,saved,other,disk],102000).map(w=>[w.path,w.active,w.status]),
   [['other.py',true,'Đang yêu cầu sửa'],['a/new.ts',false,'Đã lưu']])
})

test('page outline goes past the wrapper to screens, actions and calls',()=>{
 const at=(file,line)=>({file,line})
 const group=(owner,component,label,rows,extra={})=>({owner,component,label,rows,file:owner.split(':')[0],...extra})
 const outline=pageOutline({sourceGroups:[
   group('page.tsx:1','Route','Thân thành phần',[{label:'Render Room',target:at('Room.tsx',5)}]),
   group('Room.tsx:5','Room','enter()',[{label:'startExam',http:{verb:'POST',endpoint:'/exams/{id}/start'}}]),
   group('Room.tsx:5','Room','Thân thành phần',[{label:'Render Review',target:at('Review.tsx',3)},{label:'Render Badge',target:at('Badge.tsx',1)}]),
   group('Review.tsx:3','Review','onClick',[{label:'reload'}],{caption:'Tải lại',heading:'Xem bài làm'}),
   group('Badge.tsx:1','Badge','Thân thành phần',[{label:'Render span'}])
 ]})
 assert.deepEqual(outline.map(item=>item.label),['Thao tác trên trang','Xem bài làm','Thành phần khác'])
 assert.deepEqual(outline[0].leaves.map(leaf=>[leaf.id,leaf.label,leaf.detail]),
   [['source-1-0-http','startExam()','POST /exams/{id}/start'],['source-1-0','enter()',undefined]])
 assert.equal(outline[1].leaves[0].label,'Tải lại')
 assert.deepEqual(pageOutline({}),[])
 const simple=pageOutline({sourceGroups:[group('page.tsx:2','AuditPage','Thân thành phần',[
   {label:'displayPoints',ref:{file:'page.tsx',callee:'displayPoints'},target:at('score.ts',7)}
 ])]})
 assert.equal(simple[0].leaves[0].label,'displayPoints()')
 assert.equal(simple[0].leaves[0].id,'source-0-0')
 assert.deepEqual(simple[0].leaves[0].files,['page.tsx','score.ts'])
 // Every call stays reachable, with both kinds among the first six.
 const http=i=>({label:'call'+i,http:{verb:'GET',endpoint:'/'+i}})
 const many=pageOutline({sourceGroups:[
   group('P.tsx:1','P','a()',[1,2,3,4,5,6,7].map(http)),group('P.tsx:1','P','b()',[{label:'x'}]),group('P.tsx:1','P','c()',[{label:'y'}])]})
 assert.equal(many[0].leaves.length,10)
 assert.equal(new Set(many[0].leaves.map(leaf=>leaf.id)).size,10)
 assert.deepEqual(many[0].leaves.slice(0,6).map(leaf=>!!leaf.detail),[true,true,true,true,false,false])
})

test('an API opens its own backend outline, route and evidence',()=>{
 const ref=(file,line=1)=>({file,line,code:file})
 const call=(key,parent,depth,kind,name,tables=[])=>({key,parent,depth,kind,name,owner:'',detail:'',tables,call:ref('caller.py',depth+2),target:ref(name+'.py')})
 const backend={name:'pay',handler:ref('router.py'),files:['router.py','svc.py','find.py'],guards:[{key:'backend-guard-0',name:'user',detail:'',target:ref('user.py')}],
   calls:[call('backend-0',null,0,'service','svc'),call('backend-1','backend-0',1,'data','find',['orders'])],
   tables:[{name:'orders',ops:['Đọc'],target:ref('model.py'),calls:['backend-1'],uses:[{...ref('find.py'),op:'Đọc',by:'find'}]}]}
 const flow={file:'page.tsx',edges:[],hashes:{},sourceGroups:[{component:'Page',file:'page.tsx',rows:[{label:'api.pay',ref:ref('page.tsx'),http:{verb:'POST',endpoint:'/pay',file:'api.ts',backend}}]}]}
 const opened=backendCall(flow,'source-0-0-http')
 const route=backendRoute(opened)
 assert.equal(route[1].caller.file,'page.tsx')
 assert.equal(route[2].endpoint,'POST /pay')
 assert.deepEqual(route.slice(3).map(n=>n.ref.file),['svc.py','find.py','model.py'])
 assert.equal(route.at(-1).caller,backend.calls[1].target)
 const {left,right}=backendOutline(opened)
 assert.deepEqual([...left,...right].map(topic=>topic.label),['Nơi gọi','Kiểm tra trước','Xử lý chính','Dữ liệu'])
 const table=right[1].leaves[0]
 assert.equal(table.id,'be|source-0-0-http|table-orders')
 assert.equal(table.write,false)
 const picked=backendCall(flow,table.id)
 assert.deepEqual(backendRoute(picked).map(node=>node.label),['Giao diện','Dịch vụ HTTP','Handler FastAPI','Xử lý','Truy vấn','Bảng orders'])
 assert.deepEqual(backendLocations(picked).map(item=>item.file),['find.py','model.py'])
 assert.deepEqual(backendGaps(opened),['Chưa xác định được chỗ ghi dữ liệu.'])
 assert.equal(backendCall(flow,'source-0-0'),null)
 // An edit in a file behind the API belongs to the page.
 const edit={agent:'A',run:'r',task:'t',file:'svc.py',action:'Sửa',fileVersion:'sha',time:1}
 assert.equal(locateWork([{...flow,hashes:{'svc.py':'sha'}}],[edit],edit).matches[0].length,1)
})

test('a turn lists edited files with the code that calls into them',()=>{
 const base={task:'t',run:'r',agent:'Codex',time:1}
 const index={rows:[['service.py','save',3,0,''],['router.py','post',9,0,''],['repo.py','insert',5,0,''],['other.py','peek',2,0,''],['service.py','load',20,0,'']],
   calls:[[1,0,11],[0,2,4],[3,4,3]]}
 const {changed,mentioned,review}=turnImpact([
   {...base,file:'app/README.md',patchFiles:['app/README.md'],label:'apply_patch'},
   {...base,file:'service.py',action:'update',name:'save',diff:'+x'},
   {...base,file:'app/router.py',label:'Đọc tệp'},
   {...base,file:'app/secret.py',action:'update',outside:true}
 ],index,'app/')
 assert.deepEqual(changed.map(file=>[file.path,file.status,file.kind]),[['app/service.py','Đã lưu','Mã nguồn'],['app/README.md','Yêu cầu sửa','Tài liệu']])
 assert.deepEqual(changed[0].callers.map(link=>[link.path,link.direct]),[['app/router.py',true],['app/other.py',false]])
 assert.deepEqual(changed[0].callees.map(link=>link.path),['app/repo.py'])
 assert.deepEqual(mentioned.map(file=>file.path),['app/router.py'])
 assert.deepEqual(review,['app/router.py','app/other.py'])
})

test('change story names edited files, affected screens and tests',()=>{
 const page={route:'/exam',file:'web/exam.tsx',edges:[{parent:'web/exam.tsx',target:'web/score.ts'}]}
 const other={route:'/login',file:'web/login.tsx',edges:[]}
 const items=[
   {id:'p',label:'Yêu cầu sửa tệp',patchFiles:['web/score.ts'],diff:'+a\n+b'},
   {id:'s',action:'Sửa',file:'score.ts',diff:'--- a\n+++ b\n+a\n-c'},
   {id:'r',label:'Đọc tệp',file:'web/readme.md'},
   {id:'t',label:'Chạy kiểm thử',test:'pytest',exit:1,time:20},
   {id:'u',label:'Chạy kiểm thử',test:'node --test',time:10},
   {id:'v',label:'Chạy kiểm thử',test:'pytest',exit:0,time:30}]
 const story=changeStory([page,other],items,{rows:[],calls:[]},'web/')
 assert.deepEqual(story.edited.map(({path,added,removed,status})=>[path,added,removed,status]),[['web/score.ts',1,1,'Đã lưu']])
 assert.deepEqual(story.screens,[page])
 assert.deepEqual(story.seen.map(file=>file.path),['web/readme.md'])
 assert.deepEqual(story.tests.map(t=>t.result),['passed','failed','unknown'])
 const docs=changeStory([page],[{id:'d',label:'Yêu cầu sửa tệp',file:'web/a.md'}],null,'web/')
 assert.equal(docs.codeChanged,false)
 assert.equal(docs.screens.length,0)
})

test('a Java diagram follows edits in every class it calls into',()=>{
 const flow={file:'login.fxml',api:{file:'Login.java'},edges:[{target:'Login.java'}],
   javaCalls:[{target:{file:'Navigator.java'},children:[{target:{file:'Session.java'},children:[]}]}]}
 assert.deepEqual([...flowFiles(flow)],['login.fxml','Login.java','Navigator.java','Session.java'])
 const e={label:'Yêu cầu sửa tệp'}
 const writes=[{path:'Session.java',e,active:true,status:'Đang yêu cầu sửa'},{path:'Other.java',e,active:true,status:'Đang yêu cầu sửa'}]
 assert.deepEqual(liveHits(flow,writes).map(hit=>hit.path),['Session.java'])
})

test('turn progress follows the log and flags edits made after the last check',()=>{
 const at=s=>new Date(1e12+s*1000).toISOString(),now=1e12+60000
 const read={label:'Đọc tệp',file:'a.js',time:at(1),task:'t'}
 const base={edited:[],seen:[{path:'a.js'}],tests:[],codeChanged:false}
 const state=(items,story)=>Object.fromEntries(turnProgress(items,story,now).steps.map(step=>[step.id,step.state]))
 assert.deepEqual(state([read],base),{read:'now',edit:'none',test:'none',end:'none'})
 const test=time=>({label:'Kiểm thử',test:'npm test',exit:0,time:at(time),task:'t'})
 const save=time=>({action:'Sửa',file:'a.js',time:at(time),task:'t'})
 const story=event=>({...base,edited:[{path:'a.js',status:'Đã lưu'}],codeChanged:true,tests:[{event,name:'npm test',result:'passed'}]})
 const done={lifecycle:'task_complete',time:at(50),task:'t'}
 assert.equal(state([done,test(20),save(10)],story(test(20))).test,'done')
 assert.equal(state([done,save(30),test(20)],story(test(20))).test,'wait')
 assert.equal(state([done,save(30)],{...story(null),tests:[]}).test,'wait')
 assert.equal(turnProgress([read],base,now+600000).running,false)
})

test('prompt evidence stays within the selected source, project, conversation and turn',async()=>{
 const {promptSnapshot}=await import('./flow-work.mjs')
 const selection={project:'p',provider:'claude',thread:'one',turn:'42',text:'same'}
 const data={linked:true,files:[{path:'src/x.js',edits:[{diff:'+first'},{diff:'+second'}]}],
   attempts:[{status:'failed',path:'y.js'}],runs:[{id:'r',label:'npm test',test:true,state:'reported'}]}
 const snapshot=promptSnapshot(selection,data)
 const items=[...snapshot.events,...snapshot.changes]
 assert.equal(snapshot.changes[0].diff,'+first\n+second')
 assert.equal(snapshot.events[0].exit,undefined)
 const story=changeStory([],items,null)
 assert.equal(story.tests[0].result,'unknown')
 assert.equal(story.edited.find(e=>e.path==='y.js').status,'Báo lỗi')
 const steps=turnProgress(items,story).steps
 assert.equal(steps[0].state,'none')
 assert.equal(steps[1].state,'bad')
 for(const field of ['project','thread','turn','provider']){
   const other=promptSnapshot({...selection,[field]:field==='provider'?'codex':'other'},data)
   assert.notEqual(snapshot.review.key,other.review.key)
 }
 for(const missing of [{linked:false},{legacy:true},{error:'missing'}])assert.equal(promptSnapshot(selection,{...data,...missing}),null)
 assert.equal(promptSnapshot(selection,{linked:true}),null)
})

test('affected screens exclude API routes and bridge functions',()=>{
 const flows=[{file:'a.py',bridge:'pywebview',fn:'get',verb:'CALL',endpoint:'get'},{file:'a.py',verb:'GET',endpoint:'/x'},{file:'a.py',route:'/home'}]
 const story=changeStory(flows,[{action:'Sửa',file:'a.py'}],null)
 assert.deepEqual(story.functions,[flows[0]])
 assert.deepEqual(story.apis,[flows[1]])
 assert.deepEqual(story.screens,[flows[2]])
})

test('a completed turn is not evidence of successful tests or saved changes',()=>{
 const items=[{lifecycle:'task_complete'},{label:'Yêu cầu sửa tệp',file:'a.js'}]
 const {steps}=turnProgress(items,changeStory([],items,null))
 assert.equal(steps[1].state,'wait')
 assert.equal(steps[2].state,'wait')
 assert.equal(steps[3].label,'Đã kết thúc lượt')
 assert.notEqual(steps[3].state,'done')
})

test('Claude saved results and reported counts agree in live and reviewed turns',async()=>{
 const {promptSnapshot}=await import('./flow-work.mjs')
 const summary='2 test · 2 đạt · 0 lỗi'
 const time=n=>new Date(1e12+n*1000).toISOString()
 const edit={agent:'Claude Code',file:'a.ts',time:time(1),savedAt:time(4),saved:true,label:'Yêu cầu sửa tệp',state:'Đã lưu'}
 const check={test:'node --test',testSummary:summary,time:time(2)}
 const end={lifecycle:'task_complete',time:time(6)}
 const items=[end,check,edit]
 assert.equal(projectWrites(items,1e12+7000)[0].status,'Đã lưu')
 const progress=events=>turnProgress(events,changeStory([],events,null),1e12+7000)
 assert.equal(progress(items).steps[2].text,'Đã sửa thêm')
 const data={linked:true,status:'completed',files:[{path:'a.ts',edits:[]}],runs:[{test:true,id:'check',label:'node --test',state:'reported',summary}]}
 const snapshot=promptSnapshot({project:'p',provider:'claude',thread:'s',turn:'t'},data)
 for(const group of [[end,{...check,time:time(5)},edit],[...snapshot.events,...snapshot.changes]]){
   const p=progress(group)
   assert.equal(p.steps[1].text,'1 tệp đã lưu')
   assert.equal(p.steps[2].text,summary)
   assert.equal(p.steps[2].state,'reported')
   assert.equal(p.steps[3].label,'Đã kết thúc lượt')
 }
 assert.equal(changeStory([],[{test:'node --test · lệnh ghép',exit:0}],null).tests[0].result,'unknown')
})

import {coverage,layoutIssues,pixelChanges} from './review-tools.mjs'
test('preservation clauses need separate verification',()=>{
 const rows=coverage('Sửa banner, giữ nguyên logic mới',[])
 assert.equal(rows.length,2)
 assert.equal(rows[1].manual,true)
 assert.equal(coverage('Sửa màu và kích thước',[]).length,1)
})

test('match individual prompt requirements against edits only',()=>{
 const checks=coverage('1. Thêm Google login\n2. Thêm forgotPassword\n3. Sửa score.ts',[
  {path:'score.ts',edits:[{diff:' forgotPassword()\n+googleLogin()\n-old'}]}])
 assert.deepEqual(checks.map(c=>c.matches.length),[1,0,1])
 assert.equal(checks[0].matches[0].line,'+googleLogin()')
})
test('compare changed pixels and report only new layout problems',()=>{
 const a={id:'one',x:0,y:0,right:70,bottom:40,control:true}
 const b={...a,id:'two',x:80,right:120}
 const warnings=layoutIssues([a,b],[a,{...b,x:40,clipped:true,offscreen:true}])
 assert.equal(warnings.length,4)
 assert.deepEqual(layoutIssues([a,b],[a,b]),[])
 const p=new Uint8ClampedArray(4*18),q=p.slice()
 q[68]=200
 assert.deepEqual(pixelChanges(p,q,18,1),{count:1,tiles:new Set([1])})
})

test('review translates login keywords and distinguishes a test file',()=>{
 const verdict=coverage('Thêm đăng nhập Google và thêm quên mật khẩu',[
   {path:'user.test.ts',edits:[{diff:'+function googleLogin(){}'}]}])
 assert.equal(verdict.length,2)
 assert.equal(verdict[0].matches[0].test,true)
 assert.deepEqual(verdict[1].matches,[])
})

import {historySections} from './review-tools.mjs'
test('saved comparisons isolate the run and never promote unconfirmed edits',()=>{
 const e={run:'r',file:'page.tsx',diff:'@@ -1 +1 @@\n-old()\n+newValue()'}
 const sections=historySections([e,{...e,saved:true,ambiguous:true},{...e,action:'Sửa',outside:true},
   {...e,saved:true,run:'other'},{...e,action:'Sửa'}],'r','src/')
 assert.equal(sections.length,1)
 assert.equal(sections[0].path,'src/page.tsx')
 assert.equal(sections[0].rows[0].kind,'edit')
 assert.equal(historySections([{run:'r',test:'pytest'}],'r').length,0)
})
import {historySummary} from './flow-work.mjs'
test('history distinguishes shell failures, compound checks and confirmed files',()=>{
 const result=historySummary([{failed:true},{test:'pytest · lệnh ghép',exit:0},
   {lifecycle:'task_complete'},{outside:true,failed:true},{runtime:true,failed:true},
   {file:'a.py',action:'Sửa'},{file:'b.py',ambiguous:true,saved:true}])
 assert.equal(result.steps.length,3)
 assert.equal(result.errors.length,1)
 assert.notEqual(result.tests[0].tone,'good')
 assert.deepEqual(result.files,['a.py'])
})
import {testVerdict,reviewOutcome,promptSnapshot} from './flow-work.mjs'
test('latest measured result preserves earlier failures and unrelated errors',()=>{
 const label='node --test'
 const runs=[{label,test:true,state:'failed',summary:'2 test · 0 đạt · 2 lỗi'},
   {label,test:true,state:'reported',summary:'2 test · 2 đạt · 0 lỗi'}]
 const outcome=reviewOutcome({runs})
 assert.equal(outcome.previous,1)
 assert.equal(outcome.tone,'good')
 assert.match(outcome.text,/2\/2/)
 assert.equal(reviewOutcome({runs,editedAfterTest:true}).tone,'warn')
 const items=[{lifecycle:'task_complete'},...runs.map((r,i)=>({test:label,testSummary:r.summary,order:i+1}))]
 const progress=()=>turnProgress(items,changeStory([],items,null))
 assert.equal(progress().steps[3].state,'none')
 assert.equal(progress().previous,1)
 items.push({label:'Build',exit:1})
 assert.equal(progress().steps[3].state,'bad')
})
test('command success, incomplete counts and compound commands are not a test pass',()=>{
 for(const entry of [{code:0},{summary:'3 test · 2 đạt · 0 lỗi'},{summary:'0 passed'},{summary:'2 passed',label:'pytest · lệnh ghép'}])
   assert.notEqual(testVerdict({label:'pytest',...entry}).tone,'good')
 assert.equal(testVerdict({label:'pytest',summary:'2 passed',code:1}).tone,'bad')
})
test('running and stale results keep their meaning on the map and in the report',()=>{
 const run={test:true,label:'pytest',state:'running',summary:'2 passed'}
 const data={linked:true,status:'inProgress',runs:[run]}
 const snapshot=promptSnapshot({project:'p',thread:'s',provider:'claude',turn:'t',text:'test'},data)
 const items=snapshot.events
 assert.equal(turnProgress(items,changeStory([],items,null)).verdict.tone,'live')
 assert.equal(reviewOutcome(data).tone,'live')
 assert.match(reviewOutcome({runs:[{...run,state:'failed'}],editedAfterTest:true}).text,/báo lỗi.*chạy lại/)
 assert.match(testVerdict({label:'pytest',code:0}).text,/Chưa rõ số test đạt/)
})
test('evidence for a literal, a call and a test prefers the relevant code over imports',()=>{
 const file=(path,diff)=>({path,edits:[{diff}]})
 const dep='+import {displayPoints} from "./score"'
 const files=[file('page.tsx',dep+'\n+displayPoints(value)'),file('score.ts','+return score + " pts"'),
   file('audit.test.mjs',dep+'\n+assert.equal(displayPoints(1),"1 pts")')]
 const rows=coverage('Bổ sung đơn vị pts\nGọi displayPoints trên trang\nThêm kiểm thử cho displayPoints',files)
 assert.deepEqual(rows.map(r=>r.matches[0].kind),['Mã triển khai','Lời gọi','Mã kiểm thử'])
 assert.ok(rows.every(r=>r.linked))
 for(const diff of [dep,'-displayPoints(value)','+// displayPoints(value)'])
   assert.equal(coverage('Gọi displayPoints',[file('page.tsx',diff)])[0].linked,false)
})

import {messageHtml} from './chat-view.mjs'
test('local Markdown references do not leak long paths or become links',()=>{
 const html=messageHtml('[score.ts](file:///C:/Users/user/project/score.ts#L10)')
 assert.match(html,/<code>score.ts<\/code>/)
 assert.doesNotMatch(html,/file:|href|Users/)
})
test('named file, test command and instructions are different evidence',()=>{
 const files=[{path:'app/page.tsx',edits:[{diff:'+return badgeText(3)'}]},
   {path:'app/score.ts',edits:[{diff:'+export function badgeText(n:number){\r\n+return displayPoints(n)'}]},
   {path:'audit.test.mjs',edits:[{diff:"+test('badgeText',()=>assert.equal(badgeText(3),'9'))"}]}]
 const [def,call,cmd,missing,manual]=coverage('1. In app/score.ts add function badgeText returning displayPoints(n)\n2. In app/page.tsx call badgeText(3)\n3. Run node --test audit.test.mjs\n4. Run pytest\n5. Reply briefly.',files,
   [{test:true,label:'node --test',id:'1',state:'failed'}])
 assert.equal(def.matches[0].line,'+export function badgeText(n:number){')
 assert.equal(call.matches[0].path,'app/page.tsx')
 assert.equal(cmd.run.state,'failed')
 assert.equal(cmd.matches.length,0)
 assert.equal(missing.linked,false)
 assert.equal(manual.manual,true)
})
test('multi-file patch counts only individually confirmed paths',()=>{
 const event={...e,label:'Sửa tệp',file:'a',patchFiles:['a','b'],confirmedFiles:['b']}
 assert.deepEqual(turnImpact([event],{}).changed.map(f=>f.status),['Yêu cầu sửa','Đã lưu'])
 assert.equal(projectWrites([event],101000).find(f=>f.path==='b').status,'Đã lưu')
})

test('only direct single replacements show a before/after call',()=>{
 const edit={action:'Sửa',diff:'-  return <div>{tripleLabel(3)}</div>\n+  return <div>{displayPoints(3)}</div>'}
 assert.deepEqual(callChanges(edit),[{before:'tripleLabel(3)',after:'displayPoints(3)'}])
 for(const extra of [{action:null},{ambiguous:true},{directDiff:false},{truncated:true},{diff:'-one()\n@@\n+two()'},{diff:'-a()\n-b()\n+c()'}])
   assert.deepEqual(callChanges({...edit,...extra}),[])
})

import {behaviorSections} from './review-tools.mjs'
test('logout diff distinguishes context from the new step and suggests failure checks',()=>{
 const [p]=behaviorSections([{path:'session.ts',edits:[{diff:"@@ -5,2 +5,3 @@\n await api.post('/logout')\n+localStorage.removeItem('token')\n navigate('/login')"}]}])
 assert.deepEqual(p.rows.map(r=>r.kind),['same','add','same'])
 assert.equal(p.rows[1].left,null)
 assert.equal(p.rows[1].right.key,'session')
 assert.equal(p.rows[2].right.key,'route')
 assert.equal(p.tips.length,2)
})
test('keep separate edits and hunks, avoid drawing behavior from tests or comments',()=>{
 const diff="@@ -1 +1 @@\n-navigate('/home')\n+navigate('/login')\n@@ -8 +8,0 @@\n-clearToken()"
 const parts=behaviorSections([{path:'app.js',edits:[{diff,truncated:true,source:'CodeBranch'},{diff:'+// clearToken()'}]},
  {path:'tests/auth.js',edits:[{diff}]},{path:'missing',edits:[{}]}])
 assert.deepEqual(parts.map(p=>p.known),[true,true,false,false,false])
 assert.deepEqual(parts.slice(0,2).map(p=>p.rows[0].kind),['edit','remove'])
 assert.ok(parts[0].partial&&parts[0].observed)
 assert.equal(parts[2].edit,2)
})

import {affectedByFile} from './flow-work.mjs'
import {changePages} from './review-tools.mjs'
test('prompt map prioritizes recognized changes, preserves saves and nearby context',()=>{
 const diff="@@ -1,2 +1,3 @@\n await api.post('/logout')\n+localStorage.removeItem('token')\n navigate('/login')"
 const snap=promptSnapshot({project:'app',provider:'codex',thread:'s',turn:'t'},{linked:true,files:[
   {path:'auth.ts',edits:[{diff:'+let x=1'},{diff,source:'CodeBranch'}]}],attempts:[{path:'unconfirmed.ts'}]})
 const pages=changePages(snap.changes.map(e=>({path:e.file,edits:e.edits})))
 assert.equal(pages.length,2)
 assert.equal(pages[0].part.edit,2)
 assert.equal(pages[0].part.observed,true)
 assert.deepEqual(pages[0].rows.map(r=>r.kind),['same','add','same'])
 assert.equal(pages[0].step.key,'session')
})
test('impact links only the selected file even when two screens change',()=>{
 const flows=[{file:'page.ts',route:'/me',api:{file:'auth.ts'}},{file:'other/auth.ts',route:'/other'}]
 const story=changeStory(flows,['auth.ts','other/auth.ts'].map(file=>({file,action:'Sửa'})),null)
 const links=affectedByFile(story,'auth.ts')
 assert.equal(links.length,1)
 assert.equal(links[0].flow.route,'/me')
 assert.match(links[0].reason,/API/)
})
test('long patch focuses on business actions and keeps checks local to the step',()=>{
 const diff=Array(30).fill('+let x = 0').concat('+wallet.deposit(amount)','+addToCart(product)').join('\n')
 const pages=changePages([{path:'Wallet.java',edits:[{diff}]}])
 assert.equal(pages[0].step.key,'deposit')
 assert.equal(pages[1].step.key,'cart')
 assert.ok(pages[0].rows.length<=6)
 assert.equal(pages[0].tips.length,1)
 assert.match(pages[0].tips[0][1],/số dư/)
})

import {featureGroups} from './feature-review.mjs'
test('guided review groups 500 saved files while excluding failed attempts and other scopes',()=>{
 const files=Array.from({length:500},(_,i)=>({path:'src/features/'+(i%2?'materials':'classes/promotion')+'/'+i+'.py',edits:[{diff:'+def preview():'}]}))
 const snap=promptSnapshot({project:'p',provider:'claude',thread:'t',turn:'x'},{linked:true,files,attempts:[{path:'not-saved.py',status:'failed'}]})
 const story=changeStory([],snap.changes.concat(snap.events,{...snap.changes[0],outside:true,file:'private.py'}),null)
 const groups=featureGroups(story.edited)
 assert.equal(groups.length,2)
 assert.deepEqual(groups.map(g=>g.files.length),[250,250])
 assert.equal(groups[0].summary,'Xem trước')
})
test('guided review pairs a replacement in one edit only and opens its exact recorded line',()=>{
 const file={path:'src/auth.ts',status:'Đã lưu',kind:'Mã nguồn',event:{edits:[
   {diff:"-return format(n) + 'kg'\n+return format(n) + 'g'"},
   {diff:"+return format(n) + 'kg'",truncated:true}
 ]}}
 const [group]=featureGroups([file])
 assert.equal(group.steps.length,2)
 assert.match(group.steps[0].before,/kg/)
 assert.equal(group.steps[0].end,1)
 assert.equal(group.steps[1].before,undefined)
 assert.equal(group.steps[1].edit,1)
 assert.equal(group.missing,1)
})
test('guided review keeps validation messages distinct from actual failures and test files',()=>{
 const event={edits:[{diff:'+    raise BadInput("Tên tệp không hợp lệ.")'}]}
 const groups=featureGroups(['Mã nguồn','Kiểm thử'].map((kind,i)=>({path:i?'tests/a.py':'materials/service.py',kind,status:'Đã lưu',event})))
 assert.equal(groups[0].checks,1)
 assert.equal(groups[1].steps.length,0)
 assert.equal(testVerdict({label:'pytest · lệnh ghép',state:'failed'}).text,'Lệnh ghép báo lỗi')
})

import {comparisonRows} from './comparison.mjs'
import {cleanMessage} from './chat-view.mjs'
import {requirements} from './review-tools.mjs'
test('comparison prioritizes component behavior and keeps original source',()=>{
 const files=[{path:'notes.md',edits:[{diff:'-old\n+new'}]},
   {path:'Page.tsx',edits:[{diff:`-<PageBanner compact={!preview} title={preview ? name : 'Trang chủ'} icon={preview ? <A /> : <B />}>
+<PageBanner title={preview ? name : 'Trang chủ'} icon={<A />}>`}]},
   {path:'Card.vue',edits:[{diff:'-<Card size="sm"/>\n+<Card size="lg"/>'}]}]
 const rows=comparisonRows(files)
 assert.equal(rows[0].left.title,'Banner · Trang chủ')
 assert.match(rows[0].right.detail,/Bỏ tùy chọn/)
 assert.match(rows[0].left.code,/!preview/)
 assert.equal(rows[1].right.detail,'size · lg')
 assert.equal(rows.at(-1).path,'notes.md')
})
test('review ignores transport whitespace and formats structured replies',()=>{
 assert.deepEqual(requirements('&#x20; sửa giao diện'),['sửa giao diện'])
 assert.equal(cleanMessage('<send_user_message_question_reply>\n[{"question":"Mục nào?","answer":"3"}]\n</send_user_message_question_reply>').text,'Mục nào?\n3')
})

import {reviewChecks,decision} from './review-checks.mjs'
test('review separates possible impact, user feedback and verified tests',()=>{
 const data={files:[{path:'src/pay.js',edits:[{diff:'-save()\n+api.save()'}]}],runs:[{test:true,label:'pytest',code:0,summary:'5 passed'}]}
 const r=reviewChecks({data,text:'Giữ nguyên logic mới',prefix:'src/',index:{rows:[['pay.js','save'],['order.js','order'],['unrelated.js','other']],calls:[[1,0]]}})
 assert.equal(r.indirect,1)
 assert.equal(r.checks[0].label,'order.js')
 assert.equal(decision(r).title,'Lần thử đạt')
 assert.equal(decision(r).confirmed,0)
 assert.equal(decision(r,{}, {0:'no'}).title,'Bạn gặp lỗi')
 assert.equal(decision(r,{0:'no'}).title,'Chưa đúng ý')
 assert.equal(decision({...r,stale:true}).title,'Cần thử lại')
})
test('combined and failed commands never imply correct or broken business behavior',()=>{
 const runs=[{label:'pytest · lệnh ghép',test:true,code:0,summary:'5 passed'}]
 assert.equal(decision(reviewChecks({data:{runs}})).tone,'warn')
 const history={id:'one',items:[{run:'other',failed:true},{run:'one',ambiguous:true,failed:true},{run:'one',test:'pytest · lệnh ghép',exit:0}]}
 assert.equal(reviewChecks({history}).errors,0)
 history.items.push({run:'one',failed:true})
 assert.equal(decision(reviewChecks({history})).title,'Có thao tác lỗi')
 assert.equal(decision(reviewChecks({data:{runs:[{test:true,label:'pytest',code:1}]}})).title,'Kiểm thử lỗi')
})

import {wordDiff,chronological,broken} from './review-visual.mjs'
test('review highlights just the removed prop, changed operators and Unicode words',()=>{
 const [before,after]=wordDiff('<Banner compact title="Tự luyện"/>','<Banner title="Tự luyện"/>')
 assert.equal(before.filter(x=>x[1]).map(x=>x[0]).join('').trim(),'compact')
 assert.ok(after.every(x=>!x[1]))
 for(const pair of [['điểm >= 7','điểm > 8'],['Tự luyện','Luyện thi'],['','đã lưu'],['a '.repeat(900),'b '.repeat(900)]]){
   const sides=wordDiff(...pair)
   assert.deepEqual(sides.map(tokens=>tokens.map(x=>x[0]).join('')),pair)
   assert.ok(sides.flat().some(x=>x[1]))
 }
})
test('saved history orders mixed timestamps, keeps ties stable and never mutates the original',()=>{
 const input=[{time:3},{time:'1970-01-01T00:00:01Z'},{},{time:1}]
 assert.deepEqual(chronological(input),[input[1],input[3],input[0],input[2]])
 assert.equal(input[0].time,3)
})
test('error filter includes explicit failures even without exit status',()=>{
 assert.deepEqual([{failed:true},{exit:0},{exit:1},{exit:-1},{}].map(broken),[true,false,true,true,false])
})

import {reconcileTurn} from './flow-work.mjs'
test('a uniquely linked session confirms a saved path in this turn, not a specific local call',()=>{
 const event={run:'run1',task:'t',agent:'Codex',file:'a.md',label:'Yêu cầu sửa tệp',exit:0}
 const record={project:'p',events:[event],changes:[]}
 const data={run:'run1',turn:'t',scope:['p','thread','t','codex','revision'],files:[{path:'a.md',edits:[{source:'Codex'}]}]}
 const merged=reconcileTurn(record,'run1',data)
 assert.equal(turnImpact(merged.events,{}).changed[0].status,'Đã lưu')
 assert.deepEqual(historySummary(merged.events).files,['a.md'])
 assert.equal(event.turnSaved,undefined)
 assert.equal(merged.events[0].saved,undefined)
 for(const override of [{run:'run2'},{turn:'other'},{scope:['p','thread','t','claude','rev']},{scope:['other','thread','t','codex','rev']},{files:[{path:'a.md',edits:[{source:'CodeBranch'}]}]}])
   assert.deepEqual(historySummary(reconcileTurn(record,'run1',{...data,...override}).events).files,[])
 for(const other of [{failed:true},{ambiguous:true},{outside:true},{runtime:true},{agent:'Claude Code'}]){
   const mixed={...record,events:[{...event,...other}]}
   assert.deepEqual(historySummary(reconcileTurn(mixed,'run1',data).events).files,[])
 }
})
test('local patch confirmation counts exact paths once and ignores failed requests',()=>{
 assert.deepEqual(historySummary([{confirmedFiles:['a','b']},{action:'Sửa',file:'a'},{failed:true,confirmedFiles:['c']}]).files,['a','b'])
})
