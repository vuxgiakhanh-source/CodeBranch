import {taskItems,explainActivity} from './activity.mjs'
export const flowKey=f=>[f.file,f.api?.file,f.fn,f.endpoint].join('|')
const eventTime=e=>typeof e.time==='number'?e.time*1000:Date.parse(e.time)
export const isSaved=e=>!!(e.action||e.saved||e.label==='Đã lưu tệp')
const writeEvent=e=>isSaved(e)||e.patchFiles?.length||/sửa|ghi tệp|apply_patch/i.test(e.label||'')
const taskKey=e=>JSON.stringify([e.agent,e.run,e.task])
// The review contains grouped evidence, not a timestamped runtime trace.
export function promptSnapshot({project,provider,thread,turn,text},data){
 const agent={codex:'Codex',claude:'Claude Code',antigravity:'Antigravity'}[provider]
 if(!agent||!project||!thread||!turn||!data?.linked||data.error||data.legacy)return null
 const key=JSON.stringify([project,provider,thread,turn])
 const review={key,agent,request:text,turn,scope:data.revision&&data.status!=="inProgress"?[project,thread,turn,provider,data.revision]:null,status:data.status,stale:!!data.editedAfterTest}
 const common={agent,task:turn,review}
 const changes=(data.files||[]).map(({path,edits})=>({...common,id:'file:'+path,file:path,action:'Sửa',edits,
   directDiff:edits.length===1&&!edits[0].truncated&&!edits[0].unsupported&&edits[0].source!=='CodeBranch',
   label:'Đã lưu tệp',state:'Đã lưu',diff:edits.map(e=>e.diff).filter(Boolean).join('\n'),
   reasons:['Tệp được ghi nhận trong lượt đã chọn. Các lần sửa và phạm vi diff nằm trong bảng đối chiếu.']}))
 const events=(data.runs||[]).map((run,i)=>({...common,id:'cmd:'+run.id,label:run.label,order:i+1,
   test:run.test?run.label:null,exit:run.code,failed:run.state==='failed',description:run.summary,testSummary:run.summary,
   state:({reported:'Công cụ không báo lỗi',running:'Đang chạy',ok:'Đã phản hồi',failed:'Báo lỗi'})[run.state]||'Chưa rõ kết quả'}))
 for(const [i,a] of (data.attempts||[]).entries())events.push({...common,id:'attempt:'+i,file:a.path,
   label:'Yêu cầu sửa tệp',failed:a.status==='failed',state:a.status==='declined'?'Bị từ chối':a.status==='inProgress'?'Đang xử lý':'Chưa xác nhận lưu'})
 if(!events.length&&!changes.length)return null
 return {project,review,events,changes,agents:[agent],session:thread.slice(-8)}
}
function workFile(e,prefix){
 const file=e.file?.replaceAll('\\','/')
 return file&&e.action&&prefix&&!file.startsWith(prefix)?prefix+file:file
}

function backendFiles(f){
 const rows=(f.sourceGroups||[]).flatMap(group=>group.rows)
 return [f.backend,...rows.map(row=>row.http?.backend)].flatMap(backend=>backend?.files||[])
}

// A selection inside a backend map is written as be|<API on the page>|<item>.
export function backendCall(flow,key){
 const [prefix,source,item='']=String(key||'').startsWith('be|')?key.split('|'):['be',key]
 const match=/^source-(\d+)-(\d+)-http$/.exec(source)
 if(match){
   const group=flow.sourceGroups?.[Number(match[1])],row=group?.rows[Number(match[2])]
   if(!row?.http?.backend?.calls)return null
   return {source,item,backend:row.http.backend,verb:row.http.verb,endpoint:row.http.spring?.endpoint||row.http.endpoint,
     screen:{name:group.component,file:group.ui5?flow.file:group.file,ref:group.ui5?flow.ui5?.screen:row.ref},
     controller:group.ui5&&row.http.spring?row.ref:null,
     client:{name:row.label.split('.').at(-1).replace(/\(\)$/,''),file:row.http.transport?.[0].file||row.http.file,ref:row.http.transport?.[0]||row.target||row.http},api:row.http}
 }
 if(!['api','http'].includes(source)||flow.bridge||flow.javafx||!flow.backend?.calls)return null
 return {source:'api',item,backend:flow.backend,verb:flow.verb,endpoint:flow.endpoint,backendOnly:flow.springOnly||flow.backendOnly,
   screen:{name:flow.file.split('/').at(-1).replace(/\.\w+$/,''),file:flow.file,ref:flow.request},client:{name:flow.fn,file:flow.api.file,ref:flow.signature||flow.api},api:flow.api}
}

// service.py or router.py alone says little, so keep the folder.
export const shortFile=path=>{
 const parts=path.split('/')
 const label=/^(service|repository|router|routes|schemas|models|utils|views|index|page|__init__)\.\w+$/.test(parts.at(-1))?parts.slice(-2).join('/'):parts.at(-1)
 return parts[0]==='@repo'?parts[1]+'/'+label:label
}

export const isRead=ops=>ops.every(op=>op==='Đọc')

// Who calls, who may call, what it does and which tables it touches.
export function backendOutline(call){
 const {backend,source,screen,client}=call
 const id=key=>'be|'+source+'|'+key
 const step=({key,name,owner,detail,target})=>({id:id(key),label:name+'()',detail:detail||owner||target.file.split('/').at(-1),prose:true,
   hint:[(owner?owner+'.':'')+name+'()',detail,target.file].filter(Boolean).join(' · '),files:[target.file]})
 const of=kind=>backend.calls.filter(entry=>entry.kind===kind).sort((a,b)=>a.depth-b.depth).map(step)
 const services=of('service'),rules=of('rule'),queries=of('data')
 const notes=(entries,kind)=>entries.map((entry,i)=>({id:id(kind+'-'+i),label:entry.label||entry.reason,
   detail:entry.detail||entry.code,prose:true,files:[(entry.ref||entry).file]}))
 const tables=backend.tables.map(table=>({id:id('table-'+table.name),label:table.name,table:true,write:!isRead(table.ops),prose:true,
   detail:table.ops.join(' · ')+(table.detail?' · '+table.detail:''),
   hint:[table.name,table.ops.join(', '),table.detail].filter(Boolean).join(' · '),
   files:[...new Set([table.target.file,...table.uses.map(use=>use.file)])]}))
 const topic=(key,label,leaves,sub)=>leaves.length?[{id:id('topic-'+key),key,label,leaves,sub,
   files:[...new Set(leaves.flatMap(leaf=>leaf.files||[]))]}]:[]
 return {
   left:[
     ...(!call.backendOnly?topic('screen','Nơi gọi',[
       {id:id('screen'),label:screen.name,detail:'Màn hình',prose:true,files:[screen.file],hint:screen.file},
       {id:id('client'),label:client.name+'()',detail:client.file.split('/').at(-1),prose:true,files:[client.file],hint:client.file}],'Từ giao diện'):[]),
     ...topic('guard','Kiểm tra trước',backend.guards.map(step),'Người gọi và quyền'),
     ...topic('rule','Tính toán và quy tắc',rules,rules.length+' hàm'),
     ...topic('rule','Nhánh record pattern',notes(backend.cases||[],'case')),
     ...topic('rule','Ngoại lệ trong mã',notes(backend.exceptions||[],'exception')),
     ...topic('rule','Chưa nối được',notes(backend.unresolved?.filter(entry=>entry.reason)||[],'unresolved'))],
   right:[
     ...topic('service','Xử lý chính',services,services.length+' bước'),
     ...(!tables.length||backend.framework==='Spring'?topic('query','Repository và truy vấn',queries,queries.length+' hàm'):[]),
     ...topic('table','Dữ liệu',tables,tables.length+' bảng')]
 }
}

// What the code could not settle, said plainly.
export function backendGaps(call){
 const {backend,verb}=call
 return [
   !backend.calls.length&&'Chưa nối được phần xử lý phía sau hàm nhận yêu cầu.',
   backend.calls.length>0&&!backend.tables.length&&'Chưa thấy bảng dữ liệu nào trong các hàm đã nối.',
   backend.tables.length>0&&!['GET','HEAD','OPTIONS','@Scheduled'].includes(verb)&&backend.tables.every(table=>isRead(table.ops))&&'Chưa xác định được chỗ ghi dữ liệu.',
   backend.unresolved?.length>0&&'Còn '+backend.unresolved.length+' lời gọi chưa nối được.',
   backend.truncated&&'Luồng dài, chỉ hiện '+backend.calls.length+' hàm đầu.'
 ].filter(Boolean)
}

// From the handler down to the selected function or table.
export function backendRoute(call){
 const {backend,item,screen,client,controller}=call
 const spring=backend.framework==='Spring'
 const route=[...(!call.backendOnly?[{label:'Giao diện',file:screen.file,ref:screen.ref},
   ...(controller?[{label:'Controller OpenUI5',file:controller.file,ref:controller,relation:'xử lý sự kiện hoặc tuyến'}]:[]),
   ...(call.api.querySteps?call.api.querySteps.map(ref=>({label:ref.label,file:ref.file,ref,relation:'tham chiếu từ mã'})):
     [{label:'Dịch vụ HTTP',file:client.file,relation:'gọi hàm',ref:client.ref,caller:controller||screen.ref}])]:[]),
   {label:backend.trigger==='scheduled'?'Tác vụ định kỳ Spring':spring?'Controller Spring':'Handler FastAPI',file:backend.handler.file,detail:call.endpoint,relation:backend.trigger==='scheduled'?'kích hoạt theo cấu hình':'gửi HTTP',
     ref:backend.handler,caller:call.api,endpoint:call.verb+' '+call.endpoint}]
 if(spring&&!item)return route
 const guard=backend.guards.find(entry=>entry.key===item)
 if(guard)return [...route,{label:'Kiểm tra trước',file:guard.target.file,relation:guard.name+'()',ref:guard.target,caller:guard.call}]
 if(item==='screen')return route.slice(0,1)
 if(item==='client')return route.slice(0,-1)
 const [id,via]=item.split('@')
 const table=item?backend.tables.find(entry=>'table-'+entry.name===id):backend.tables[0]
 const byKey=new Map(backend.calls.map(entry=>[entry.key,entry]))
 const first=backend.calls.find(entry=>entry.kind==='service')
 const chain=[]
 const issue=/^exception-(\d+)$/.exec(item)
 const branch=/^case-(\d+)$/.exec(item)
 const pattern=branch&&backend.cases?.[Number(branch[1])]
 const fallback=issue?backend.exceptions?.[Number(issue[1])]?.parent:pattern?pattern.parent:first?.key
 const start=table?(via||table.calls[0]):issue||pattern?fallback:item.replace(/-query$/,'')||fallback
 for(let entry=byKey.get(start);entry;entry=byKey.get(entry.parent))chain.unshift(entry)
 route.push(...chain.map(entry=>({label:{service:'Xử lý',data:'Truy vấn',rule:'Tính toán'}[entry.kind],
   file:entry.target.file,relation:entry.name+'()',ref:entry.target,caller:entry.call})))
 const query=chain.at(-1)
 if(spring&&query?.kind==='data')route.push({label:'Truy vấn',file:query.target.file,relation:query.detail,ref:query.evidence?.[0]||query.target})
 if(table&&chain.length)route.push({label:'Bảng '+table.name,file:table.target.file,relation:table.ops.join(', '),
   ref:table.target,caller:chain.at(-1).target})
 if(pattern)route.push({label:pattern.label,file:pattern.ref.file,relation:'điều kiện trong switch',ref:pattern.ref})
 return route
}

export function backendLocations(call){
 const {backend,item,api}=call
 if(!item)return [call.screen.ref,...(api.querySteps||[]),api,api.contract,backend.handler,backend.decorator]
 if(item==='screen')return [call.screen.ref]
 if(item==='client')return [call.client.ref,api]
 const [id]=item.split('@')
 const table=backend.tables.find(entry=>'table-'+entry.name===id)
 if(table)return [...table.uses,table.target,table.ddl].filter(Boolean)
 const note=/^(exception|case|unresolved|runtime)-(\d+)$/.exec(item)
 if(note){
   const entry=backend[({exception:'exceptions',case:'cases'})[note[1]]||note[1]]?.[Number(note[2])]
   return entry?[entry.ref||entry,entry.handler,entry.declaration].filter(Boolean):[]
 }
 const entry=[...backend.calls,...backend.guards].find(value=>value.key===item.replace(/-query$/,''))
 return entry?[entry.target,entry.call,entry.condition,...entry.evidence||[]].filter(Boolean):[]
}

export function latestLiveWrite(items,now=Date.now()){
 const ended=new Set(items.filter(e=>['task_complete','turn_aborted'].includes(e.lifecycle)).map(taskKey))
 let latest=null
 for(const e of items){
   if(!e.task||!e.run||e.lifecycle||e.runtime||e.outside||e.ambiguous||e.staticOnly||
     e.failed||e.exit>0||!writeEvent(e)||!(e.file||e.patchFiles?.length)||ended.has(taskKey(e)))continue
   const age=now-eventTime(e)
   if(!(age>=0&&age<120000))continue
   if(!latest||eventTime(e)>eventTime(latest))latest=e
 }
 return latest
}

// Every file whose change can alter this diagram, including the Java and Python calls it opens into.
export const websocketReplyRefs=reply=>[reply.origin,reply.send,reply.receive,reply.clientRegistration,
 reply.dispatcher,reply.clientCase,reply.callback].filter(Boolean)
export const websocketRefs=link=>[link.origin,link.send,link.entry,link.route,link.decode,
 link.registration,link.dispatch,link.case,link.handler,...(link.responses||[]).flatMap(websocketReplyRefs)].filter(Boolean)

export function flowFiles(f){
 const nested=(calls=[])=>calls.flatMap(call=>[call.target?.file,...nested(call.children)])
 return new Set([f.file,f.api?.file,f.registration?.file,f.backend?.handler.file,f.backend?.registration?.file,
   ...(f.edges||[]).map(edge=>edge.target),...backendFiles(f),...nested(f.javaCalls),...nested(f.pythonCalls),
   ...(f.websocket||[]).flatMap(link=>websocketRefs(link).map(ref=>ref.file))].filter(Boolean))
}
// Recent writes on this diagram, shown even while the view itself is pinned to an earlier step.
export function liveHits(f,writes,prefix=''){
 const files=flowFiles(f)
 return writes.map(({path,e,active,status})=>({path:e.action&&prefix&&!path.startsWith(prefix)?prefix+path:path,e,active,verb:status}))
   .filter(hit=>files.has(hit.path))
}

export function locateWork(flows,items,focus,prefix='',now=Date.now()){
 const work=[]
 if(focus?.task&&focus.run&&!focus.ambiguous&&!focus.runtime){
   const scope=taskItems(items,focus)
   const ended=scope.some(e=>['task_complete','turn_aborted'].includes(e.lifecycle))
   for(const e of scope){
     if(e.lifecycle||e.outside||e.ambiguous||e.staticOnly)continue
     const paths=new Set([workFile(e,prefix),...(e.patchFiles||[])])
     for(const path of paths){
       if(!path)continue
       const time=eventTime(e)
       const active=!ended&&e.state==='Đã gọi'&&now-time>=0&&now-time<120000&&!e.failed&&e.exit==null&&!e.action
       const verb=e.failed||e.exit>0?'Lỗi':isSaved(e)||e.confirmedFiles?.includes(path)?'Đã lưu':/Đọc tệp|Xem mã nguồn/.test(e.label)?(active?'Đang đọc':'Yêu cầu đọc'):e.patchFiles?.length||/sửa|ghi tệp/i.test(e.label)?(active?'Đang yêu cầu sửa':'Yêu cầu sửa'):explainActivity(e,now).status
       work.push({path,e,active,verb})
     }
   }
 }
 const matches=flows.map(f=>{
   const paths=flowFiles(f)
   return work.filter(w=>paths.has(w.path)&&(!w.e.action||w.e.fileVersion&&w.e.fileVersion===f.hashes[w.path]))
 })
 const first=work.find(w=>matches.some(m=>m.includes(w)))
 const target=writeEvent(focus||{})?focus:first?.e
 const candidates=target?matches.flatMap((m,i)=>m.some(w=>w.e===target)?[i]:[]):[]
 return {work,matches,candidates}
}

export function stepDiffs(step,items,focus,prefix){
 const files=step.sourceFile?[step.sourceFile]:step.files
 return locateWork([step.analysisFlow],items,focus,prefix).matches[0].filter(({path,e})=>
   files.includes(path)&&e.action&&e.diff&&workFile(e,prefix)===path)
}

const fileKind=path=>/\.(mdx?|rst|txt)$/i.test(path)?'Tài liệu':/(^|\/)(test_[^/]*|tests?\/.*|[^/]*\.(test|spec)\.\w+)$/i.test(path)?'Kiểm thử':
 /(^|\/)(alembic|migrations)\/|\.sql$/i.test(path)?'Cơ sở dữ liệu':/\.(css|scss|less)$/i.test(path)?'Kiểu dáng':
 /\.(json|ya?ml|toml|ini|env|lock|cfg)$/i.test(path)?'Cấu hình':/\.(tsx|jsx|html|vue|svelte|fxml)$/i.test(path)?'Giao diện':'Mã nguồn'

// What one AI turn touched, and which files call into or are used by it.
export function turnImpact(items,index,prefix=''){
 const files=new Map(),rank={'Đã lưu':4,'Báo lỗi':3,'Yêu cầu sửa':2,'Nhắc tới':1}
 for(const e of items){
   if(e.outside||e.ambiguous||e.lifecycle||e.runtime||e.staticOnly)continue
   const write=writeEvent(e),failed=e.failed||e.exit>0
   const baseStatus=isSaved(e)?'Đã lưu':write?(failed?'Báo lỗi':'Yêu cầu sửa'):'Nhắc tới'
   for(const path of new Set([workFile(e,prefix),...(e.patchFiles||[])])){
     if(!path)continue
     const status=!failed&&(e.confirmedFiles?.includes(path)||e.turnSaved?.includes(path))?'Đã lưu':baseStatus
     const known=files.get(path)||{path,kind:fileKind(path),status,event:e,names:new Set(),callers:new Map(),callees:new Map()}
     if(rank[status]>rank[known.status]||status===known.status&&e.diff&&!known.event.diff)Object.assign(known,{status,event:e})
     if(e.turnSaved?.includes(path))known.fromTurn=true
     if(e.action&&e.name)known.names.add(e.name)
     files.set(path,known)
   }
 }
 const rows=index?.rows||[]
 for(const [a,b] of index?.calls||[]){
   const from=rows[a],to=rows[b]
   if(!from||!to||from[0]===to[0])continue
   const link=(map,row,direct)=>{
     const path=prefix+row[0],entry=map.get(path)||{path,direct:false,event:{file:path,fn:row[1],line:row[2],owner:row[4],staticOnly:true}}
     if(direct&&!entry.direct)Object.assign(entry,{direct,event:{file:path,fn:row[1],line:row[2],owner:row[4],staticOnly:true}})
     map.set(path,entry)
   }
   const target=files.get(prefix+to[0]),source=files.get(prefix+from[0])
   if(target)link(target.callers,from,target.names.has(to[1]))
   if(source)link(source.callees,to,source.names.has(from[1]))
 }
 const all=[...files.values()].map(({names,...file})=>({...file,
   callers:[...file.callers.values()].sort((a,b)=>b.direct-a.direct),callees:[...file.callees.values()].sort((a,b)=>b.direct-a.direct)}))
 const changed=all.filter(file=>file.status!=='Nhắc tới').sort((a,b)=>b.callers.length-a.callers.length)
 const own=new Set(changed.map(file=>file.path))
 return {changed,mentioned:all.filter(file=>file.status==='Nhắc tới'),
   review:[...new Set(changed.flatMap(file=>file.callers.map(entry=>entry.path)))].filter(path=>!own.has(path))}
}

const isPreviewRoute=flow=>flow.file.includes('/(preview)/')||!!flow.route?.split('/').includes('preview')
// Diff coordinates can be relative to a function or stale. Match the after-context in the current file.
export function matchingDiffRows(lines,diff){
 const matched=new Set()
 const text=diff.split(/\r?\n/)
 for(let i=0;i<text.length;i++){
   const header=text[i].match(/^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/)
   if(!header)continue
   let before=Number(header[1]??1),after=Number(header[2]??1)
   const context=[],added=[]
   for(let j=i+1;j<text.length&&(before||after);j++){
     const op=text[j][0]
     if(op==='\\')continue
     if(op==='-'&&before){before--;continue}
     if(op!==' '&&op!=='+'||!after||op===' '&&!before)break
     if(op==='+')added.push(context.length)
     else before--
     after--
     context.push(text[j].slice(1))
   }
   if(before||after||!added.length)continue
   let start=-1
   for(let offset=0;offset<=lines.length-context.length;offset++){
     if(!context.every((line,k)=>line===lines[offset+k]))continue
     if(start!==-1){start=-1;break}
     start=offset
   }
   if(start!==-1)for(const row of added)matched.add(start+row+1)
 }
 return matched
}

const diffLines=diff=>{
 let added=0,removed=0
 for(const line of diff.split('\n')){
   if(line.startsWith('+')&&!line.startsWith('+++'))added++
   else if(line.startsWith('-')&&!line.startsWith('---'))removed++
 }
 return {added,removed}
}
// The same turn in plain terms: files seen and edited, screens that use them, tests run.
// Only compare adjacent replacements in one recorded edit. Do not infer execution.
export function callChanges(event){
 if(!event?.action||event.directDiff===false||event.truncated||event.ambiguous||event.outside||!event.diff)return []
 const result=[]
 const call=line=>{
   const m=line.trim().match(/^(?:return\s+)?(?:<[\w-]+>\{)?(?:await\s+)?([a-zA-Z_$][\w$]*(?:\.[\w$]+)*\([^()]{0,60}\))(?:\}<\/[\w-]+>)?;?$/)
   return m&&!/^(if|for|while|switch|catch|with)\(/.test(m[1])?m[1]:null
 }
 const rows=event.diff.split(/\r?\n/)
 for(let i=0;i<rows.length;i++){
   if(!rows[i].startsWith('-')||!rows[i+1]?.startsWith('+')||rows[i-1]?.startsWith('-')||rows[i+2]?.startsWith('+'))continue
   const before=call(rows[i].slice(1)),after=call(rows[i+1].slice(1))
   if(before&&after&&before!==after)result.push({before,after})
 }
 return result
}

export function changeStory(flows,items,index,prefix='',writes=[]){
 const events=[...new Set([...items,...writes.map(write=>write.e)])]
 const {changed,mentioned}=turnImpact(events,index,prefix)
 const active=new Set(writes.filter(write=>write.active).map(write=>write.path))
 const edited=changed.map(file=>{
   // A saved version and the patch behind it carry the same lines, so count one kind only.
   const own=events.filter(e=>e.diff&&!e.outside&&!e.ambiguous&&(workFile(e,prefix)===file.path||e.patchFiles?.length===1&&e.patchFiles[0]===file.path))
   const saved=own.filter(e=>e.action)
   const total={added:0,removed:0}
   for(const e of saved.length?saved:own){
     const lines=diffLines(e.diff)
     total.added+=lines.added
     total.removed+=lines.removed
   }
   return {...file,...total,live:active.has(file.path)}
 })
 const code=edited.filter(file=>!['Tài liệu','Kiểm thử'].includes(file.kind)),paths=new Set(code.map(file=>file.path))
 const hit=flows.filter(flow=>!isPreviewRoute(flow)&&[...flowFiles(flow),...(flow.sourceGroups||[]).flatMap(group=>group.rows.flatMap(row=>[row.ref?.file,row.target?.file]))].some(path=>paths.has(path)))
 const screens=hit.filter(f=>f.javafx||f.route&&!f.verb).sort((a,b)=>paths.has(b.file)-paths.has(a.file))
 const apis=hit.filter(f=>!f.bridge&&!screens.includes(f)&&(f.verb||f.endpoint))
 const functions=hit.filter(f=>!screens.includes(f)&&!apis.includes(f))
 const shown=new Set([...paths,...edited.map(file=>file.path),...screens.map(flow=>flow.file)])
 const review=new Map()
 for(const file of code)for(const caller of file.callers){
   if(shown.has(caller.path))continue
   if(!review.has(caller.path))review.set(caller.path,{path:caller.path,event:caller.event,uses:[]})
   review.get(caller.path).uses.push(file.path)
 }
 const tests=items.filter(e=>e.test&&!e.outside&&!e.ambiguous).sort((a,b)=>(eventTime(b)||0)-(eventTime(a)||0)||(b.order||0)-(a.order||0)).map(event=>({event,name:event.test,
   result:event.failed||Number.isInteger(event.exit)&&event.exit!==0||failedSummary(event.testSummary)?'failed':event.exit===0&&!String(event.test).includes('lệnh ghép')?'passed':event.testSummary?'reported':'unknown'}))
 return {edited,seen:mentioned,screens,apis,functions,review:[...review.values()],tests,codeChanged:code.length>0}
}

// Display project evidence even when it cannot be linked to a diagram or turn.
export function projectWrites(items,now=Date.now()){
 const ended=new Set(items.filter(e=>['task_complete','turn_aborted'].includes(e.lifecycle)).map(taskKey))
 const files=new Map()
 for(const e of [...items].sort((a,b)=>eventTime(b)-eventTime(a))){
   const age=now-eventTime(e)
   const agent=e.agent||(e.codex?'Codex':null)
   if(!agent||e.outside||e.ambiguous||e.staticOnly||e.runtime||e.lifecycle||
      !(age>=0&&age<120000)||(!writeEvent(e)&&e.label!=='Đã lưu tệp'))continue
   const saved=isSaved(e)
   const failed=e.failed||e.exit>0
   const active=!saved&&!failed&&e.state==='Đã gọi'&&e.exit==null&&!ended.has(taskKey(e))
   const status=failed?'Báo lỗi':saved?'Đã lưu':active?'Đang yêu cầu sửa':'Đã yêu cầu sửa'
   for(const path of [e.file,...(e.patchFiles||[])]){
     if(!path)continue
     const key=JSON.stringify([agent,path.replaceAll('\\','/')])
     const confirmed=!failed&&e.confirmedFiles?.includes(path)
     if(!files.has(key))files.set(key,{agent,path,status:confirmed?'Đã lưu':status,active:active&&!confirmed,e})
   }
 }
 return [...files.values()].sort((a,b)=>Number(b.active)-Number(a.active))
}

// Screens, actions and API calls of a page, read from its call groups.
export function pageOutline(flow){
 const groups=flow.sourceGroups||[]
 const owners=new Map()
 groups.forEach((group,i)=>{
   if(!group.owner)return
   if(!owners.has(group.owner))owners.set(group.owner,{component:group.component,heading:group.heading,groups:[]})
   owners.get(group.owner).groups.push(i)
 })
 const at=ref=>ref&&ref.file+':'+ref.line
 const rowsOf=owner=>owners.get(owner).groups.flatMap(g=>groups[g].rows.map((row,r)=>({row,group:groups[g],id:'source-'+g+'-'+r})))
 const isRender=row=>/^(Render|Xuất lại) /.test(row.label)
 const renders=owner=>{
   const found=new Map()
   for(const entry of rowsOf(owner)){
     const target=at(entry.row.target)
     if(isRender(entry.row)&&owners.has(target)&&target!==owner&&!found.has(target))found.set(target,{...entry,owner:target})
   }
   return [...found.values()]
 }
 if(!owners.size)return []
 // Skip wrapper pages that only render the real screen.
 let roots=[{owner:groups[0].owner,id:'source-0-0'}]
 for(let depth=0;depth<4;depth++){
   const children=roots.flatMap(root=>renders(root.owner))
   if(!children.length||children.length>2||roots.some(root=>topic(root,false).size))break
   roots=children
 }
 function collect(start,nested){
   const seen=new Set(),queue=[start],api=new Map(),actions=new Map()
   while(queue.length){
     const owner=queue.shift()
     if(seen.has(owner)||!owners.has(owner))continue
     seen.add(owner)
     for(const {row,group,id} of rowsOf(owner)){
       if(row.http){
         const key=row.http.verb+' '+(row.http.spring?.endpoint||row.http.endpoint)
         if(!api.has(key))api.set(key,{id:id+'-http',label:row.label.split('.').at(-1)+'()',detail:key,hint:key+(row.http.backend?' · '+row.http.backend.name+'()':''),file:row.http.file,deep:!!row.http.backend?.calls?.length,files:[row.http.file,...(row.http.backend?.files||[])]})
       }
       const name=group.caption||(/^[\w$]+\(\)$/.test(group.label)?group.label:null)
       if(name&&!actions.has(name))actions.set(name,{id,label:name,visible:!!group.caption,hint:group.component+' · '+group.label,file:group.file})
       if(row.target&&(nested||!isRender(row)))queue.push(at(row.target))
     }
   }
   return {api:[...api.values()],actions:[...actions.values()].sort((a,b)=>b.visible-a.visible)}
 }
 function topic(entry,nested){
   const {component,heading}=owners.get(entry.owner)
   const {api,actions}=collect(entry.owner,nested)
   // Keep room for both kinds when a screen has many of each.
   const first=api.length>3&&actions.length>2?4:6
   const all=[...api.slice(0,first),...actions.slice(0,Math.max(2,6-api.length)),...api.slice(first),...actions.slice(Math.max(2,6-api.length))]
   return {id:entry.id,label:heading||component,component,api:api.length,actions:actions.length,leaves:all,size:all.length}
 }
 const main=roots.map(root=>({...topic(root,false),main:true,...(roots.length===1&&{label:'Thao tác trên trang'})})).filter(item=>item.size)
 const seen=new Set(roots.map(root=>root.owner))
 const screens=[],plain=[]
 for(const child of roots.flatMap(root=>renders(root.owner))){
   if(seen.has(child.owner))continue
   seen.add(child.owner)
   const item=topic(child,true)
   ;(item.size?screens:plain).push(item)
 }
 screens.sort((a,b)=>b.size-a.size)
 const rest=[...screens.slice(7),...plain]
 const result=[...main,...screens.slice(0,7)]
 if(rest.length)result.push({id:rest[0].id,label:'Thành phần khác',other:rest.length,api:0,actions:0,
   leaves:rest.map(({id,component,label})=>({id:id+'',label:component,hint:label}))})
 // A page can compute its display value without a button or HTTP request.
 if(!result.length){
   for(const {owner} of roots){
     const leaves=rowsOf(owner).filter(({row})=>row.ref?.callee&&!isRender(row)).map(({id,row})=>({
       id,label:row.ref.callee+'()',hint:row.ref.code,files:[row.ref.file,row.target?.file].filter(Boolean)
     }))
     if(leaves.length)result.push({id:leaves[0].id,label:'Lời gọi trên trang',component:owners.get(owner).component,
       calls:leaves.length,leaves,size:leaves.length})
   }
 }
 return result
}

const failedSummary=s=>/\bFAILED\b|(?:^|\s)[1-9]\d* (?:lỗi|failed|errors?)/u.test(s||'')
// A successful command and a measured test result are different kinds of evidence.
export function testVerdict({summary='',state,code,label=''}={},stale=false){
 const failed=state==='failed'||Number.isInteger(code)&&code!==0||failedSummary(summary)
 if(stale)return {tone:'warn',text:failed?'Lần trước báo lỗi · Đã sửa thêm, cần chạy lại':'Đã sửa sau kiểm thử · Cần chạy lại'}
 if(state==='running')return {tone:'live',text:'Đang kiểm thử'}
 if(failed)
   return {tone:'bad',text:label.includes('lệnh ghép')?'Lệnh ghép báo lỗi':'Lần kiểm thử mới nhất báo lỗi'}
 if(!label)return {tone:'warn',text:'Chưa thấy kiểm thử'}
 if(!label.includes('lệnh ghép')){
   const node=/^(\d+) test · (\d+) đạt · 0 lỗi$/.exec(summary)
   const python=/^(\d+) test · OK$/.exec(summary)
   const pytest=/^(\d+) passed$/.exec(summary)
   const count=+(node||pytest||[])[1]
   if(count>0&&(!node||count===+node[2]))return {tone:'good',text:'Lần cuối đạt '+count+'/'+count+' test'}
   if(python&&+python[1]>0)return {tone:'good',text:'Lần cuối · '+summary}
   if(summary)return {tone:'info',text:'Lần cuối · '+summary}
   if(code===0)return {tone:'info',text:'Lệnh xong · Chưa rõ số test đạt'}
 }
 return {tone:'warn',text:'Chưa rõ kết quả kiểm thử'}
}

export function reviewOutcome(data){
 const tests=(data.runs||[]).filter(r=>r.test)
 const latest=tests.at(-1)
 const previous=tests.slice(0,-1).filter(r=>testVerdict(r).tone==='bad').length
 return {...testVerdict(latest,data.editedAfterTest),previous,latest}
}

export function historySummary(items){
 const steps=items.filter(e=>!e.outside&&!e.runtime&&!e.lifecycle&&!e.action)
 const failed=e=>!!e.failed||Number.isInteger(e.exit)&&e.exit!==0
 const errors=steps.filter(failed)
 const tests=steps.filter(e=>e.test).map(e=>({event:e,...testVerdict({
   label:e.test,code:e.exit,summary:e.testSummary||'',state:failed(e)?'failed':'unknown'
 })}))
 const files=[...new Set(items.filter(e=>!e.outside&&!e.runtime&&!e.ambiguous).flatMap(e=>[
   ...(isSaved(e)&&e.file?[e.file]:[]),...(e.failed||e.exit>0?[]:[...(e.confirmedFiles||[]),...(e.turnSaved||[])])
 ]))]
 return {steps,errors,tests,files}
}

export function turnProgress(items,{edited,seen,tests,codeChanged},now=Date.now()){
 const ended=items.find(e=>['task_complete','turn_aborted'].includes(e.lifecycle))
 const work=items.filter(e=>!e.lifecycle&&!e.outside&&!e.runtime).sort((a,b)=>(eventTime(b)||0)-(eventTime(a)||0))
 const latest=work[0]
 const review=items[0]?.review
 const running=review?review.status==='inProgress':!ended&&!!latest&&now-eventTime(latest)>=0&&now-eventTime(latest)<180000
 const kind=latest&&(latest.test?'test':writeEvent(latest)?'edit':/đọc|xem|tìm|tra cứu/i.test(latest.label||'')?'read':'other')
 const on=name=>running&&kind===name
 const lastEdit=Math.max(0,...work.filter(isSaved).map(e=>e.savedAt?Date.parse(e.savedAt):eventTime(e)))
 const test=tests[0],stale=review?review.stale:!!test&&lastEdit>eventTime(test.event)
 const saved=edited.filter(file=>file.status==='Đã lưu').length
 const stopped=ended?.lifecycle==='turn_aborted'||review?.status==='interrupted'
 const otherFailed=review?.status==='failed'||work.some(e=>!e.test&&(e.failed||Number.isInteger(e.exit)&&e.exit!==0))
 const failed=otherFailed||test?.result==='failed'
 const previous=tests.slice(1).filter(t=>t.result==='failed').length
 const verdict=testVerdict(test&&{label:test.name,state:test.event?.state==='Đang chạy'?'running':test.result,summary:test.event?.testSummary,code:test.event?.exit},stale)
 const complete=!!ended||review?.status==='completed'
 const editFailed=edited.some(file=>file.status==='Báo lỗi')
 const editText=saved?(saved===edited.length?saved:saved+'/'+edited.length)+' tệp đã lưu':edited.length?'Chưa xác nhận lưu':''
 return {running,stale,latest:running?latest:null,verdict,previous,otherFailed,stopped,steps:[
   {id:'read',label:'Đọc mã',state:on('read')?'now':seen.length?'done':'none',text:seen.length?seen.length+' tệp':''},
   {id:'edit',label:'Sửa',state:editFailed?'bad':on('edit')?'now':saved&&saved===edited.length?'done':edited.length?'wait':'none',text:editText},
   {id:'test',label:'Kiểm thử',state:on('test')&&test?.result==='unknown'?'now':test?.result==='failed'?'bad':stale?'wait':test?.result==='passed'?'done':test?.result==='reported'?'reported':test||codeChanged?'wait':'none',
     text:stale?'Đã sửa thêm':test?.event?.testSummary||(test?.result==='failed'?'Báo lỗi':test?.result==='passed'?'Mã thoát 0':test?'Chưa rõ kết quả':codeChanged?'Chưa thấy lệnh':'')},
   {id:'end',label:stopped?'Đã dừng':running?'Đang xử lý':complete?'Đã kết thúc lượt':review?'Lượt đã chọn':'Chưa rõ kết thúc',state:stopped||failed?'bad':'none',text:otherFailed?'Có thao tác báo lỗi':previous?previous+' lần kiểm thử trước báo lỗi':''}
 ]}
}

// Explain links using the same file scope as changeStory. A file link does
// not prove that a particular branch calls the line changed by this turn.
export function affectedByFile(story,path){
 const links=[]
 for(const flow of [...story.screens,...story.apis,...story.functions]){
   const source=(flow.sourceGroups||[]).flatMap(g=>g.rows)
   const reason=flow.file===path?'Định nghĩa trong':
     flow.api?.file===path?'Liên kết API trong':
     flow.backend?.handler?.file===path?'Xử lý yêu cầu trong':
     source.some(row=>row.target?.file===path)?'Có lời gọi tới':
     flowFiles(flow).has(path)||source.some(row=>row.ref?.file===path)?'Có liên kết tới':null
   if(reason)links.push({flow,reason})
 }
 return links
}

// A session can confirm a file in the turn without proving which local call saved it.
// Never change a tool's exit status, timing, or the stored observation.
export function reconcileTurn(record,run,data){
 const [project,thread,task,provider,revision]=data?.scope||[]
 const agent={codex:'Codex',claude:'Claude Code',antigravity:'Antigravity'}[provider]
 if(!agent||!thread||!task||!revision||project!==record.project||data.turn!==task||data.run!==run)return record
 const rows=[...record.events,...record.changes]
 const safe=e=>e.run===run&&e.task===task&&!e.runtime&&!e.outside&&!e.ambiguous&&
   (e.agent===agent||e.agent?.startsWith(agent+' '))
 if(!rows.some(safe)||rows.some(e=>e.runtime||(!e.outside&&e.task&&!safe(e))))return record
 const files=new Set((data.files||[]).filter(f=>f.edits?.length&&
   f.edits.some(edit=>edit.source!=='CodeBranch')).map(f=>f.path))
 const events=record.events.map(e=>{
   if(!safe(e)||!writeEvent(e)||e.failed||e.exit>0)return e
   const paths=[...new Set([e.file,...(e.patchFiles||[])].filter(p=>p&&files.has(p)))]
   if(!paths.length)return e
   return {...e,turnSaved:paths}
 })
 return {...record,events}
}
