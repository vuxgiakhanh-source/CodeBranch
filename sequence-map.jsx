import React,{useLayoutEffect,useRef,useState} from 'react'
import {ArrowDownLeft,CodeXml,Globe,Workflow} from 'lucide-react'

function pythonRows(edges,depth=0){
 return edges.flatMap(edge=>[
   {from:2,to:2,label:edge.name+'()',key:edge.key,note:edge.caller+'() · nếu tới dòng '+edge.call.line,depth,work:{files:[edge.target.file],fn:edge.name}},
   ...pythonRows(edge.children,depth+1)
 ])
}

function javaRows(edges,controllerFile,depth=0){
 const lane=ref=>ref.file===controllerFile?1:2
 return edges.flatMap(edge=>[
   {from:lane(edge.call),to:lane(edge.target),label:(edge.call.file===edge.target.file?'':edge.targetOwner+'.')+edge.name+'('+(edge.parameterTypes||[]).join(', ')+')',
    key:edge.key,issues:edge.issues,exception:edge.context==='Trong khối catch'||depth>0&&/báo lỗi$/.test(edge.context||''),
    note:[edge.repeated?'Đã mở ở bước khác':'',!depth&&/(thành công|báo lỗi)$/.test(edge.context||'')?'':edge.context,(edge.call.file===controllerFile?'Dòng ':edge.call.file.split('/').at(-1)+' · dòng ')+edge.call.line].filter(Boolean).join(' · '),depth,work:{files:[edge.target.file],fn:edge.name}},
   ...javaRows(edge.children,controllerFile,depth+1)
 ])
}

// Callbacks of an async call run later, and only one of the two outcomes does.
function javaGroups(flow){
 const file=flow.signature.file,outcome=edge=>/thành công$/.test(edge.context||'')?'success':/báo lỗi$/.test(edge.context||'')?'failure':'request'
 const of=kind=>javaRows(flow.javaCalls.filter(edge=>outcome(edge)===kind),file)
 const sockets=(flow.websocket||[]).flatMap((link,i)=>{
   const key='ws-'+i
   return [{from:2,to:3,label:link.packet,key,network:true,note:link.unresolved||'Gói tin xác định từ mã',
     issues:link.sendIssues,work:{files:[link.send.file,link.origin.file],fn:'send'}},
     ...(link.handler?[
       {from:3,to:3,key:key+'-route',label:'Giải mã và định tuyến',note:link.dispatch.file.split('/').at(-1)+' · dòng '+link.dispatch.line,
         issues:link.routerIssues,work:{files:[link.dispatch.file],fn:'route'}},
       {from:3,to:4,key:key+'-handler',label:link.method+'()',note:link.handler.file.split('/').at(-1),
         issues:link.issues,work:{files:[link.handler.file],fn:link.method}}
     ]:[]),
     ...(link.responses||[]).flatMap((reply,j)=>{
       if(!reply.callback)return []
       const id=key+'-reply-'+j
       return [
         {from:4,to:2,key:id,label:reply.packet,network:true,reply:true,
           note:'Phản hồi WebSocket từ mã',work:{files:[reply.send.file],fn:'send'}},
         {from:2,to:2,key:id,label:'Dispatcher · '+reply.packet,note:reply.clientCase.file.split('/').at(-1)},
         {from:2,to:2,key:id,label:reply.method+'()',note:reply.callback.file.split('/').at(-1),
           work:{files:[reply.callback.file],fn:reply.method}}
       ]
     })
   ]
 })
 return [{kind:'request',rows:[
   {from:0,to:1,label:flow.fn+'()',key:'bridge',issues:flow.signature.issues,note:flow.dynamic?'Dòng '+flow.signature.line:flow.request.code,work:{files:[file],fn:flow.fn}},...of('request')]},
   {kind:'request',block:'websocket',rows:sockets},
   {kind:'success',block:'async',title:'Nếu tác vụ bất đồng bộ thành công',rows:of('success')},
   {kind:'failure',block:'async',title:'Nếu tác vụ bất đồng bộ báo lỗi',rows:of('failure')}
 ].filter(group=>group.rows.length)
}

// A backend request read from top to bottom: handler, processing, data.
function backendRows(call,withRules,laneIndexes){
 const byKey=new Map(call.backend.calls.map(entry=>[entry.key,entry]))
 const spring=call.backend.framework==='Spring'
 const lane=entry=>!entry?0:entry.kind==='data'?(laneIndexes?.repository??2):(laneIndexes?.service??1)
 const parents=new Set()
 for(const entry of call.backend.calls.filter(entry=>entry.kind!=='rule')){
   for(let parent=byKey.get(entry.parent);parent;parent=byKey.get(parent.parent))parents.add(parent.key)
 }
 const shown=call.backend.calls.filter(entry=>withRules||entry.kind!=='rule'||spring&&parents.has(entry.key))
 const caller=entry=>{
   let parent=byKey.get(entry.parent)
   while(parent&&!shown.includes(parent))parent=byKey.get(parent.parent)
   return parent
 }
 return shown.flatMap(entry=>{
   const tables=entry.kind==='data'&&call.backend.tables.filter(table=>entry.tables.includes(table.name))
   const ops=tables?tables.map(table=>table.name+' ('+[...new Set(table.uses.filter(use=>use.by===entry.name).map(use=>use.op.toLowerCase()))].join(', ')+')').join(', '):''
   const key='be|'+call.source+'|'+entry.key
   const row={from:lane(caller(entry)),to:lane(entry),label:(spring?entry.owner+'.':'')+entry.name+'()',key,branch:entry.branch,
     note:spring?[entry.condition?.code,entry.detail].filter(Boolean).join(' · '):ops||entry.detail||entry.owner,
     title:entry.detail,work:{files:[entry.target.file],fn:entry.name}}
   if(!spring||entry.kind!=='data')return [row]
   return [row,{from:laneIndexes.repository,to:laneIndexes.query,label:entry.detail||'Truy vấn chưa rõ',key:key+'-query',branch:entry.branch,note:entry.query?.replace(/\s+/g,' ').slice(0,140)},
     ...(tables||[]).map(table=>({from:laneIndexes.query,to:laneIndexes.table,label:table.name,key:'be|'+call.source+'|table-'+table.name+'@'+entry.key,branch:entry.branch,note:table.ops.join(', ')+' · '+entry.name+'()'}))]
 })
}

// Calls outside try or a promise chain stay in one plain list; the rest split by outcome.
function sourceSections(rows){
 const sections=[],blocks=new Map()
 for(const row of rows){
   const {flow}=row
   if(!flow){
     if(!sections.length||sections.at(-1).block!=null)sections.push({rows:[]})
     sections.at(-1).rows.push(row)
     continue
   }
   if(!blocks.has(flow.id)){
     const block={block:flow.id,kind:flow.kind,failureTitle:flow.failureTitle,before:[],ok:[],fail:[],finally:[],after:[]}
     blocks.set(flow.id,block)
     sections.push(block)
   }
   blocks.get(flow.id)[flow.part].push(row)
 }
 return sections.flatMap(section=>{
   if(section.block==null)return [{kind:'request',rows:section.rows}]
   const {block,kind,before,ok,fail,after}=section
   const http=before.some(row=>row.network)
   return [
     {kind:'request',rows:before},
     {kind:'success',block,title:http?'Nếu yêu cầu thành công':'Nếu không có lỗi',rows:ok},
     {kind:'failure',block,title:section.failureTitle||(kind==='try'?'Nếu khối try ném lỗi':'Nếu Promise bị từ chối'),rows:fail},
     {kind:'request',title:'Luôn chạy sau cùng',tag:'finally',rows:section.finally},
     {kind:'request',title:'Chạy tiếp sau khi đã xử lý lỗi',tag:'then',rows:after}
   ].filter(group=>group.rows.length)
 })
}

export function SequenceMap({flow,hits,show,pick,layout,call,rules}){
 if(call)return <SequenceFlow {...{flow,hits,show,pick,layout,call,rules}}/>
 if(!flow.api)return <SourceSequence {...{flow,hits,show,pick,layout}}/>
 return <SequenceFlow flow={flow} hits={hits} show={show} pick={pick} layout={layout}/>
}

const noHandler='Nhóm này không tự bắt lỗi của yêu cầu HTTP · Nơi gọi có thể xử lý'
function SourceSequence({flow,hits,show,pick,layout}){
 const groups=flow.sourceGroups||[]
 const defaultIndex=groups.findIndex(group=>group.rows.some(row=>row.http))
 const [choice,setChoice]=useState(Math.max(0,defaultIndex))
 const [modelUpdates,showModelUpdates]=useState(false)
 const [showSetup,setShowSetup]=useState(false)
 const picked=/^source-(\d+)-/.exec(pick)
 const index=picked?Number(picked[1]):choice
 const group=groups[index]
 if(!group)return <div className="seq-empty">
   <p>Chưa nối được điểm gọi từ trang này.</p>
   <button onClick={()=>show('start','Mã khai báo trang')}>Xem mã khai báo trang</button>
 </div>
 const basename=file=>file.split('/').at(-1)
 const components=new Map()
 groups.forEach((item,i)=>{
   const key=item.component+' · '+basename(item.file)
   if(!components.has(key))components.set(key,[])
   components.get(key).push({item,i})
 })
 const callbackFailures=new Map()
 for(const row of group.rows){
   if(!row.binding||row.target?.body==null)continue
   const groupIndex=groups.findIndex(candidate=>candidate.file===row.target.file&&candidate.body===row.target.body)
   const failures=groupIndex===-1?[]:groups[groupIndex].rows.flatMap((step,rowIndex)=>step.flow?.part==='fail'?
     [{step,groupIndex,rowIndex,handlerName:row.target.name+'()'}]:[])
   if(row.argumentBinding){
     for(const use of (row.related||[]).filter(link=>link.kind==='invoke'&&link.from&&
         link.from.file===row.receiver.file&&link.from.line===row.receiver.line)){
       const index=groups.findIndex(candidate=>candidate.file===use.file&&candidate.rows.some(step=>
         step.flow?.kind==='try'&&step.flow.part==='before'&&step.ref.line===use.line&&step.ref.code===use.code))
       if(index===-1)continue
       const candidate=groups[index]
       const call=candidate.rows.find(step=>step.flow?.kind==='try'&&step.flow.part==='before'&&
         step.ref.line===use.line&&step.ref.code===use.code)
       candidate.rows.forEach((step,rowIndex)=>{
         if(step.flow?.id===call.flow.id&&step.flow.part==='fail'&&
            !failures.some(existing=>existing.groupIndex===index&&existing.rowIndex===rowIndex))
           failures.push({step,groupIndex:index,rowIndex,participant:row.receiver,handlerName:candidate.label})
       })
     }
   }
   if(failures.length)callbackFailures.set(row,failures)
 }
 const javaFiles=[...new Set(group.rows.map(row=>row.http?.spring?.handler.file).filter(Boolean))]
 const sourceRows=[...group.rows,...[...callbackFailures.values()].flatMap(rows=>rows.map(({step})=>step))]
 const hasHttp=sourceRows.some(row=>row.http)
 const screenFile=group.fragment?.ref.file||flow.file
 const lanes=group.ui5?[
   [group.fragment?'Fragment XML':'Màn hình XML',basename(screenFile),screenFile],
   ['Controller OpenUI5',basename(group.file),group.file],
   ...(hasHttp?[
     ['Dịch vụ HTTP',basename(group.rows.find(row=>row.http).http.transport[0].file)],
     ...(javaFiles.length?[['API Java',javaFiles.length===1?basename(javaFiles[0]):javaFiles.length+' controller',javaFiles.length===1?javaFiles[0]:null]]:[])
   ]:[])
 ]:[[group.component||basename(group.file),group.component===basename(group.file).replace(/\.[^.]+$/,'')?null:basename(group.file),group.file]]
 const participants=new Map([[group.file,0]])
 const addParticipant=(id,name,detail,file)=>{
   if(!participants.has(id)){
     participants.set(id,lanes.length)
     lanes.push([name,detail,file])
   }
   return participants.get(id)
 }
 if(!group.ui5){
   for(const {target,http,requestOwner} of sourceRows){
     if(target?.file&&target.file!==group.file&&!requestOwner)addParticipant(target.file,basename(target.file),null,target.file)
     for(const step of http?.querySteps||[])addParticipant(step.file,basename(step.file),null,step.file)
   }
 }
 const componentParticipant=part=>addParticipant(
   JSON.stringify(['component',part.file,part.line]),part.name||basename(part.file),null,part.file
 )
 for(const row of group.rows){
   if(!row.binding||!row.requestOwner)continue
   componentParticipant(row.receiver)
   for(const link of row.related||[]){
     if(link.from)componentParticipant(link.from)
     if(link.to)componentParticipant(link.to)
   }
   componentParticipant(row.requestOwner)
 }
 const networkParticipant=hasHttp&&!group.ui5?addParticipant('network','HTTP','Yêu cầu mạng'):null
 const receiverFor=http=>{
   const handler=http.spring?.handler||http.backend?.handler
   return handler?.file?addParticipant(handler.file,basename(handler.file),null,handler.file):networkParticipant
 }
 // The reply is drawn once per block, after its first request.
 const answered=new Set()
 const isSetup=row=>row.setup&&!row.flow
 const setupCount=group.rows.filter(isSetup).length
 function callRows(row,key,from,place){
   const targetFile=row.target?.file
   const to=participants.get(targetFile)??from
   const {http}=row
   const steps=http?.querySteps||[]
   const work=targetFile&&to!==from&&{files:[targetFile],fn:row.label.split('.').at(-1).replace(/\W.*$/,'')}
   const result=[{from,to,label:row.label,key,flow:place,work,
     note:['Dòng '+row.ref.line,row.context,row.unresolved].filter(Boolean).join(' · ')}]
   if(!http)return result
   const keyHttp=key+'-http'
   let sender=to
   for(const step of steps){
     const destination=participants.get(step.file)
     result.push({from:sender,to:destination,key:keyHttp,flow:place,label:step.label,detailNetwork:true,
       note:basename(step.file)+' · dòng '+step.line})
     sender=destination
   }
   const dest=receiverFor(http)
   const handler=http.spring?.handler||http.backend?.handler
   result.push({from:sender,to:networkParticipant,key:keyHttp,flow:place,network:true,
     label:http.verb+' '+(http.spring?.endpoint||http.endpoint),
     note:[basename(http.file)+' · dòng '+http.line,http.unresolved,
       http.backend?.prefixDefaults?.length?'Prefix mặc định trong mã':null].filter(Boolean).join(' · ')})
   if(dest!==networkParticipant){
     const fn=http.spring?.name||http.backend?.name
     result.push({from:networkParticipant,to:dest,key:keyHttp,flow:place,label:fn||'Xử lý yêu cầu',detailNetwork:true,
       note:basename(handler.file)+' · dòng '+handler.line,work:{files:[handler.file],fn}})
   }
   if(place?.part==='before'&&!answered.has(place.id)){
     answered.add(place.id)
     const replyFlow={...place,part:'ok'}
     if(dest!==networkParticipant)result.push({from:dest,to:networkParticipant,flow:replyFlow,
       label:'Trả kết quả HTTP',key:keyHttp,reply:true})
     result.push({from:networkParticipant,to:sender,flow:replyFlow,label:'Phản hồi API',key:keyHttp,network:true,reply:true})
     if(sender!==from)result.push({from:sender,to:from,flow:replyFlow,label:'Trả kết quả về trang',key,reply:true})
   }
   return result
 }
 const rows=group.rows.flatMap((row,i)=>{
   const key='source-'+index+'-'+i
   if(isSetup(row)&&!showSetup&&key!==pick&&setupCount<group.rows.length)return []
   if(group.ui5){
     if(row.modelUpdate&&!modelUpdates&&key!==pick)return []
     const http=row.http,spring=http?.spring
     if(http)return [{from:1,to:2,key,flow:row.flow,label:row.label,note:basename(http.transport[0].file)},
       {from:2,to:spring?3:2,key:key+'-http',flow:row.flow,label:http.verb+' '+http.endpoint,network:true,
       work:spring&&{files:[spring.handler.file],fn:spring.name},
       note:[row.context,'Qua '+basename(http.transport[0].file),spring?spring.owner+'.'+spring.name+'()':http.ambiguous?'Nhiều tuyến Spring khớp':'Chưa khớp tuyến Spring'].filter(Boolean).join(' · ')}]
     return [{from:row.from,to:row.to,key,flow:row.flow,label:row.label,note:['Dòng '+row.ref.line,row.context].filter(Boolean).join(' · ')}]
   }
   const {flow:place}=row
   if(row.binding){
     const handler=row.requestOwner?componentParticipant(row.target):participants.get(row.target.file)??0
     const receiver=row.receiver?componentParticipant(row.receiver):handler
     const steps=[{from:0,to:receiver,label:row.label,key,
       note:'Dòng '+row.ref.line+' · '+row.context}]
     for(const [j,link] of (row.related||[]).entries()){
       const from=componentParticipant(link.from)
       const target=link.to?componentParticipant(link.to):handler
       const label=link.kind==='forward'?'Truyền '+link.prop:
         link.kind==='event'?'Gắn '+link.prop+' → '+row.target.name+'()':link.code
       steps.push({from,to:target,label,key:key+'-callback-'+j,
         note:basename(link.file)+' · dòng '+link.line+' · '+link.label})
     }
     if(row.http){
       const dest=receiverFor(row.http)
       const keyHttp=key+'-http'
       steps.push({from:componentParticipant(row.requestOwner||row.target),to:networkParticipant,key:keyHttp,network:true,
         label:row.http.verb+' '+row.http.endpoint,note:basename(row.http.file)+' · dòng '+row.http.line})
       const endpointHandler=row.http.spring?.handler||row.http.backend?.handler
       if(dest!==networkParticipant&&endpointHandler)steps.push({from:networkParticipant,to:dest,key:keyHttp,
         label:row.http.spring?.name||row.http.backend?.name||'Xử lý yêu cầu',detailNetwork:true,
         note:basename(endpointHandler.file)+' · dòng '+endpointHandler.line})
     }
     for(const {step,groupIndex,rowIndex,participant,handlerName} of callbackFailures.get(row)||[]){
       const failureTitle=step.flow.kind==='try'?'Nếu khối try trong '+handlerName+' ném lỗi':
         'Nếu Promise trong '+handlerName+' bị từ chối'
       steps.push(...callRows(step,key+'-handler-'+groupIndex+'-'+rowIndex,participant?componentParticipant(participant):handler,{
         ...step.flow,id:key+'-handler-'+step.flow.id,failureTitle
       }))
     }
     return steps
   }
   return callRows(row,key,0,place)
 })
 const sections=sourceSections(rows)
 const unhandled=!group.ui5&&group.rows.some(row=>row.http)&&!group.rows.some(row=>row.flow?.part==='fail'||callbackFailures.has(row))
 const select=({key,label,network,detailNetwork})=>{
   const [,groupIndex,rowIndex,kind,handlerGroup,handlerRow]=key.split('-')
   const group=groups[Number(kind==='handler'?handlerGroup:groupIndex)]
   const row=group.rows[Number(kind==='handler'?handlerRow:rowIndex)]
   if(group.ui5){
     const route=[{label:group.fragment?'Fragment XML':'Màn hình XML',file:group.fragment?.ref.file||flow.file,ref:group.fragment?.ref},
       {label:'Controller OpenUI5',file:group.file,relation:'gắn sự kiện / tuyến'}]
     if(network){
       const http=row.http
       route.push({label:'Gửi HTTP',file:http.transport[0].file,detail:http.fetchPath,relation:'gọi hàm'})
       if(http.spring)route.push({label:http.spring.owner+'.'+http.spring.name+'()',file:http.spring.handler.file,
         detail:http.spring.endpoint,relation:'khớp phương thức và tuyến Spring'})
     }else if(row.target&&row.target.file!==group.file)route.push({label:row.label,file:row.target.file,relation:'điều hướng'})
     show(key,label,route)
     return
   }
   const route=[{label:group.component,file:group.file}]
   if(row.target)route.push({label:row.label,file:row.target.file,relation:'tham chiếu từ mã'})
   if((network||detailNetwork)&&row.http){
     route.push(...(row.http.querySteps||[]).map(ref=>({label:ref.label,file:ref.file,relation:'tham chiếu từ mã',ref})))
     route.push({label:row.http.spring?'Controller Spring':row.http.backend?'Handler FastAPI':'HTTP',file:row.http.backend?.handler.file,
       detail:row.http.spring?.endpoint||row.http.endpoint,relation:'gửi HTTP'})
   }
   show(key,label,route)
 }
 return <div className={layout==='cards'?'source-sequence':'source-sequence source-sequence-diagram'}>
   <label>Nhóm lời gọi <select value={index} onChange={event=>{
     const next=Number(event.target.value)
     setChoice(next)
     show('source-'+next+'-0',groups[next].rows[0].label)
   }}>
     {[...components].map(([name,options])=><optgroup key={name} label={name}>
       {options.map(({item,i})=><option key={i} value={i}>{item.label} · dòng {item.rows[0].ref.line}</option>)}
     </optgroup>)}
 </select></label>
   {setupCount>0&&setupCount<group.rows.length&&<label>
     <input type="checkbox" checked={showSetup} onChange={event=>setShowSetup(event.target.checked)}/>
     Hiện bước khởi tạo và đọc tham số ({setupCount})
   </label>}
   {group.ui5&&group.rows.some(row=>row.modelUpdate)&&<label><input type="checkbox" checked={modelUpdates}
     onChange={event=>showModelUpdates(event.target.checked)}/> Hiện các bước cập nhật màn hình</label>}
   {layout==='cards'?<div className="execution-cards">
     <div className="execution-card-title"><Workflow aria-hidden="true"/><span>
       <strong>Lời gọi trong mã</strong><small>Chưa ghi nhận lượt chạy</small>
     </span></div>
     {unhandled&&<p className="seq-unhandled">{noHandler}</p>}
     {sections.map((section,i)=><section key={i} className={'execution-group '+section.kind} aria-label={section.title||'Lời gọi'}>
     {section.title&&<h3>{section.title}</h3>}<ol>{section.rows.map(row=>{
       const Icon=row.network?Globe:row.reply?ArrowDownLeft:CodeXml
       return <li key={row.key+row.label}><button type="button" aria-pressed={pick===row.key&&!row.reply} onClick={()=>select(row)}>
         <span className="execution-order" aria-hidden="true"/>
         <Icon className="execution-icon" aria-hidden="true"/>
         <span className="execution-label"><strong>{row.label}</strong><small>{row.note}</small></span>
         <span className="execution-type">{row.network?'HTTP':row.reply?'Trả kết quả':'Vị trí mã'}</span>
       </button></li>
     })}</ol></section>)}
   </div>:<SequenceDiagram {...{flow,hits,pick,lanes,select}} groups={sections} note={unhandled?noHandler:null} sourceOnly/>}
 </div>
}

function SequenceFlow({flow,hits,show,pick,layout,call,rules}){
 const fileName=path=>path.split('/').at(-1)
 const spring=call?.backend.framework==='Spring'
 const springLanes=spring?[
   ['controller',call.backend.trigger==='scheduled'?'Tác vụ định kỳ':'Controller Java',call.backend.owner||call.backend.name,call.backend.handler.file],
   ...(call.backend.calls.some(entry=>entry.kind!=='data')?[['service','Service','Xử lý nghiệp vụ']]:[]),
   ...(call.backend.calls.some(entry=>entry.kind==='data')?[['repository','Repository','Spring Data'],['query','Truy vấn','Khai báo hoặc sinh từ tên']]:[]),
   ...(call.backend.tables.length?[['table','Bảng dữ liệu',call.backend.tables.length+' bảng có khai báo']]:[])
 ]:[]
 const laneIndexes=Object.fromEntries(springLanes.map(([id],i)=>[id,i]))
 const lanes=spring?springLanes.map(([, ...label])=>label):call?[
   ['Nhận yêu cầu',call.backend.name+'()',call.backend.handler.file],
   ['Xử lý',[...new Set(call.backend.calls.filter(entry=>entry.kind==='service'&&entry.owner).map(entry=>entry.owner))].slice(0,2).join(', ')||'Hàm đã nối'],
   ['Dữ liệu',call.backend.tables.length?call.backend.tables.length+' bảng':'Chưa thấy bảng']
 ]:flow.javafx?[
   [flow.entry==='initialize'?'Khởi tạo':flow.dynamic?'Sự kiện Java':'Giao diện FXML',fileName(flow.dynamic?flow.signature.file:flow.file),flow.file],
   [flow.dynamic?'Lớp xử lý':'Controller',flow.controller,flow.signature.file],
   ['Lớp Java liên quan','Chỉ lời gọi đã nối'],
   ...(flow.websocket?.length?[['WebSocket','Nhận và định tuyến phía máy chủ']]:[]),
   ...(flow.websocket?.some(link=>link.handler)?[['Handler máy chủ','Theo loại gói đăng ký']]:[])
 ]:flow.bridge?[
   ['JavaScript',fileName(flow.file),flow.file],
   ['pywebview','js_api',flow.registration.file],
   ['Python',flow.fn+'()',flow.signature.file]
 ]:[
   ['Giao diện',fileName(flow.file),flow.file],
   ['Dịch vụ',fileName(flow.api.file),flow.api.file],
   flow.backend?['FastAPI',flow.backend.name+'()',flow.backend.handler.file]:['API',flow.endpoint]
 ]
 const traced=call?backendRows(call,rules,laneIndexes):[]
 const groups=call?[{kind:'request',rows:[
   ...call.backend.guards.map(entry=>({from:0,to:0,label:entry.name+'()',key:'be|'+call.source+'|'+entry.key,note:entry.detail||'Kiểm tra trước khi xử lý',work:{files:[entry.target.file],fn:entry.name}})),
   ...traced.filter(row=>!row.branch)
 ]},...(spring?call.backend.exceptions?.map((entry,i)=>({kind:'failure',block:'java-exception-'+i,
   title:entry.branch?'Nếu khối try bắt ngoại lệ':'Ngoại lệ có dấu vết trong mã',
   rows:[{from:entry.parent?(laneIndexes.service??0):0,to:entry.handler?0:entry.parent?(laneIndexes.service??0):0,
     label:entry.label,key:'be|'+call.source+'|exception-'+i,note:entry.detail},
     ...traced.filter(row=>entry.branch&&row.branch===entry.branch)]
 }))||[]:[])]:flow.javafx?javaGroups(flow):flow.bridge?[{kind:'request',rows:[
   {from:0,to:1,label:'1. '+flow.fn+'()',key:'request'},
   {from:1,to:2,label:'2. Gọi phương thức Python đã đăng ký',key:'bridge',work:{files:[flow.signature.file],fn:flow.fn}},
   ...pythonRows(flow.pythonCalls||[]),
   {from:2,to:1,label:'3. Trả kết quả khi phương thức hoàn tất',key:'bridge',reply:true},
   {from:1,to:0,label:'4. Tiếp tục sau await nếu Promise thành công',key:'request',reply:true}
 ]}]:[
   {kind:'request',rows:[
     {from:0,to:1,label:'1. '+flow.fn,key:'request',work:{files:[flow.api.file],fn:flow.fn}},
     {from:1,to:2,label:'2. '+flow.verb+' '+flow.endpoint,key:'http',network:true,work:flow.backend&&{files:[flow.backend.handler.file],fn:flow.backend.name},
      note:flow.timeoutMs?'Tối đa '+flow.timeoutMs/1000+' giây':null}
   ]},
   {kind:'success',title:'Nếu yêu cầu thành công',rows:[
     {from:2,to:1,label:'3. Phản hồi API',key:'response',network:true,reply:true},
     {from:1,to:0,label:'4. Trả dữ liệu về giao diện',key:'return',reply:true},
     {from:0,to:0,label:flow.profile?'5. Hiện tên học sinh':flow.promiseCatch?'5. Chạy hàm xử lý kết quả':'5. Tiếp tục sau await',key:'ok'}
   ]},
   {kind:'failure',title:flow.promiseError==='then-rejection'?'Nếu Promise của dịch vụ bị từ chối':
     flow.promiseCatch?'Nếu chuỗi Promise bị từ chối':'Nếu khối try ném lỗi',rows:[
     ...(flow.promiseError==='then-rejection'?[{from:1,to:0,label:'3. Promise của dịch vụ bị từ chối',key:'rejection',reply:true}]:[]),
     {from:0,to:0,label:(flow.promiseError==='then-rejection'?'4. ':'3. ')+
       (flow.retry?'Đặt trạng thái lỗi để hiện nút “Thử lại”':flow.onlyLog?'Ghi lỗi vào console':
         flow.promiseError==='then-rejection'?'Chạy hàm xử lý Promise bị từ chối':flow.promiseCatch?'Chạy .catch()':'Chạy khối catch'),key:'fail'}
   ]}
 ]
 const select=({key,label,from,to,network,reply})=>show(key,label.replace(/^\d+\. /,''),[...new Set([from,to])].map((i,index)=>({
   label:lanes[i][0],detail:lanes[i][1],file:lanes[i][2],
   relation:index?(network?(key.startsWith('ws-')?(reply?'phản hồi WebSocket':'gửi WebSocket'):reply?'phản hồi HTTP':'gửi HTTP'):(reply?'trả kết quả':'gọi hàm')):undefined
 })))
 if(layout==='cards')return <div className="execution-cards">
   <div className="execution-card-title">
     <Workflow aria-hidden="true"/>
     <span><strong>Luồng từ mã</strong><small>Chưa có bản ghi chạy liên kết</small></span>
   </div>
   {groups.map(({kind,title,rows,block})=><section key={block||kind} className={'execution-group '+kind} aria-label={title||'Gửi yêu cầu'}>
     {title&&<h3>{title}</h3>}
     <ol>{rows.map(row=>{
       const step=/^(\d+)\. (.*)$/.exec(row.label)
       const Icon=row.network?Globe:row.reply?ArrowDownLeft:CodeXml
       const source=lanes[row.from][0]+(row.from===row.to?'':' → '+lanes[row.to][0])
       return <li key={row.key+row.label}>
         <button type="button" aria-pressed={pick===row.key} onClick={()=>select(row)}>
           <span className="execution-order">{step?.[1]}</span>
           <Icon className="execution-icon" aria-hidden="true"/>
           <span className="execution-label"><strong>{step?.[2]||row.label}</strong><small>{row.note||source}</small></span>
           <span className="execution-type">{row.network?(row.key.startsWith('ws-')?'WebSocket':'HTTP'):row.reply?'Trả kết quả':'Lời gọi'}</span>
         </button>
       </li>
     })}</ol>
   </section>)}
 </div>
 return <SequenceDiagram {...{flow,hits,pick,lanes,groups,select,call}}/>
}

function SequenceDiagram({flow,hits,pick,lanes,groups,select,call,note:remark,sourceOnly=false}){
 const diagram=useRef(null)
 useLayoutEffect(()=>{
   const map=diagram.current
   function fit(){
     const width=map.offsetWidth
     const height=map.offsetHeight
     if(!width||!height)return
     map.style.setProperty('--sequence-width',width+'px')
     map.style.setProperty('--sequence-height',height+'px')
   }
   const observer=new ResizeObserver(fit)
   observer.observe(map)
   fit()
   return ()=>observer.disconnect()
 },[])
 const x=lane=>(lane+.5)*100
 const renderGroup=({kind,title,tag,rows},index,list)=><section className={'seq-group '+kind} key={kind+index} aria-label={title||'Gửi yêu cầu'}>
     {title&&<h3><b>{tag||(index?'else':list.length>1?'alt':'opt')}</b> {title}</h3>}
     {rows.map(({from,to,label,key,reply,note,network,detailNetwork,depth,work,issues,exception})=>{
       const same=from===to
       const reversed=from>to
       const left=x(Math.min(from,to))/lanes.length+'%'
       const own=work?hits.filter(hit=>work.files.includes(hit.path)&&(!hit.e.action||!hit.e.name||hit.e.name===work.fn)):[]
       const hit=own.find(entry=>entry.active)||own[0]
       const open=()=>select({key,label,from,to,network:network||detailNetwork,reply})
       return <div className={'seq-row'+(same?' self':'')+(reversed?' reverse':'')+(reply?' reply':'')+(network?' network':'')+(depth!==undefined?' python-call-row':'')+(hit?hit.active?' ai-live':' ai-done':'')} key={key+label} style={{'--step-start':left,'--span':Math.abs(from-to)||1,'--python-depth':depth}}>
        <button data-last={same&&from===lanes.length-1||undefined} data-exception={exception||undefined} aria-pressed={pick===key&&!(sourceOnly&&reply)} onClick={open}>
          {flow.javafx&&typeof label==='string'?label.split(/(?=\()/).map((part,i)=><React.Fragment key={i}>{i>0&&<wbr/>}{part}</React.Fragment>):typeof label==='string'?label.split(/(?<=[a-z.])(?=[A-Z])/).map((word,i)=><React.Fragment key={i}>{i>0&&<wbr/>}{word}</React.Fragment>):label}{note&&<small>{note}</small>}
          {issues?.length>0&&<span className="seq-issues">{issues.map((issue,i)=><small className="seq-issue" key={i}>{issue.callback?'Trong hàm gọi lại · ':''}{issue.kind==='catch'?'Bắt':'Có thể ném'} {issue.type} · {work.files[0].split('/').at(-1)}:{issue.line}</small>)}</span>}
          {hit&&<em className={hit.active?'work-badge running':'work-badge'}>{hit.e.agent} · {hit.verb}</em>}
        </button>
        <span className="seq-arrow" aria-hidden="true" onClick={open}/>
       </div>
     })}
    </section>
 // Success and error of one block share a frame; everything else stands alone.
 const frames=[]
 for(const group of groups){
   const outcome=group.kind!=='request'
   const last=frames.at(-1)
   if(outcome&&last?.outcome&&last.block===group.block)last.groups.push(group)
   else frames.push({outcome,block:group.block,groups:[group]})
 }
 return <div className="seq-scroll">
  <section ref={diagram} className={flow.javafx?"seq-map javafx-sequence":"seq-map"} style={{'--seq-columns':lanes.length}} aria-label="Sơ đồ tuần tự">
   <div className="seq-caption">{call?'Đọc từ mã theo thứ tự dòng gọi · Nhánh thực tế phụ thuộc điều kiện':sourceOnly?'Vị trí lời gọi trong mã · Thứ tự thực tế phụ thuộc nhánh và callback':flow.javafx?'JavaFX · '+(flow.javaCompiler?'Mỗi hàm mở rộng một lần':'Phân tích cơ bản, có thể thiếu liên kết')+(flow.javaLimited?' · Đã giới hạn số bước':''):flow.bridge?'Lời gọi có căn cứ trong mã · Các nhánh Python chỉ chạy nếu tới dòng gọi':flow.backend?'Khớp khai báo FastAPI trong mã':flow.backendAmbiguous?'Có nhiều tuyến FastAPI khớp · Sơ đồ dừng tại API':'Phân tích mã frontend'} · Chưa ghi nhận lượt chạy{remark&&<b>{remark}</b>}</div>
   {flow.javaUnknown?.length>0&&<details className="java-unknown"><summary>{flow.javaUnknown.length} vị trí chưa xác định được đích gọi</summary>
    <ul>{flow.javaUnknown.map((u,i)=><li key={i}>{u.name}() · {u.file.split('/').at(-1)}:{u.line}</li>)}</ul></details>}
   <div className="seq-lanes">
    {lanes.map(([name,file,path],i)=>{
     const active=path&&hits.find(hit=>hit.path===path&&hit.active)
     return <div key={i} title={path} className={active?'ai-touch':undefined}><strong>{sourceOnly?name.split(/(?<=[a-z])(?=[A-Z])|(?=\.[a-z]+$)/).map((part,j)=><React.Fragment key={j}>{j>0&&<wbr/>}{part}</React.Fragment>):name}</strong>{file&&<code>{flow.javafx&&typeof file==='string'?file.split(/(?=Controller$)/).map((s,i)=><React.Fragment key={i}>{i>0&&<wbr/>}{s}</React.Fragment>):file}</code>}
     {active&&<span className="work-badge running">{active.e.agent} · {active.verb}</span>}</div>
    })}
   </div>
   <div className="seq-body">
    <div className="seq-lifelines" aria-hidden="true">{lanes.map((_,i)=><i key={i}/>)}</div>
    {frames.map((frame,i)=>frame.outcome?<div className="seq-alternatives" key={i}>{frame.groups.map(renderGroup)}</div>:
      <React.Fragment key={i}>{frame.groups.map(renderGroup)}</React.Fragment>)}
   </div>
  </section>
 </div>
}
