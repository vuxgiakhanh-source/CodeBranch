import {SequenceMap} from './sequence-map.jsx'
import {BackendMap,MindMap,PageMindMap,stepNames,useDiagramPan} from './page-map.jsx'
import {ChangeMap} from './change-map.jsx'
import {taskItems} from './activity.mjs'
import {SourceFilePreview} from './business-step.jsx'
import React,{useState,useEffect,useMemo,useRef} from 'react'
import {highlightSource} from './engineering.jsx'
import {isSaved,changeStory,turnProgress,liveHits,backendCall,backendGaps,backendLocations,backendRoute,flowFiles,flowKey,latestLiveWrite,locateWork,projectWrites,shortFile,websocketRefs,websocketReplyRefs} from './flow-work.mjs'
import {ArrowLeft,GitBranch,CodeXml,Globe,Boxes,Monitor,Eye,Network,GraduationCap,UserRound,Sparkles} from 'lucide-react'
const fileName=p=>p.split('/').at(-1)
const dependencyKey=edge=>['dependency',edge.parent,edge.target,edge.line].join(':')
const title=f=>f.title||(f.bridge?f.fn+'()':/StudentDashboard/.test(f.file)?'Tổng quan học sinh':({'/login':'Đăng nhập','/change-password':'Đổi mật khẩu'})[f.endpoint]||fileName(f.file))
// Pages first, then loose code flows, then preview pages.
const choiceRank=flow=>flow.javafx||flow.route&&!/preview/.test(flow.route)?0:flow.route?2:1
const flowOptionLabel=flow=>{
 if(flow.route){
   const name=flow.title?.endsWith(' · '+flow.route)?flow.title.slice(0,-flow.route.length-3):''
   return name?flow.route+' — '+name:flow.route
 }
 if(flow.bridge)return flow.fn+'()'
 if(flow.verb&&flow.endpoint)return flow.verb+' '+flow.endpoint
 return fileName(flow.file)
}
// Step standing for the whole function, used before a branch is selected.
export function flowStep(f){
 const backend=f.backend
 const locations=[f.start,f.request,f.signature,f.api,backend?.handler,
   ...(f.parts||[]).flatMap(part=>[part.usage,part.source]),
   ...(f.sourceGroups||[]).flatMap(group=>group.rows.flatMap(row=>[row.ref,row.target,...(row.related||[]),row.http,row.http?.backend?.handler]))
 ].filter(ref=>ref?.file&&ref.line)
 const files=[...new Set([f.file,...locations.map(ref=>ref.file),...(f.parts||[]).map(part=>part.target)].filter(Boolean))]
 return {
   root:true,flow:flowKey(f),analysisFlow:f,functionName:title(f),key:'start',label:title(f),
   locations:[...new Map(locations.map(ref=>[ref.file+'|'+ref.line,ref])).values()],files,
   edges:f.edges.filter(edge=>files.includes(edge.parent)&&files.includes(edge.target)),
   route:f.api&&!f.bridge&&!f.javafx?[
     {label:'Giao diện',file:f.file},
     {label:'Dịch vụ HTTP',file:f.api.file,relation:'gọi hàm'},
     {label:backend?'Handler FastAPI':'API',file:backend?.handler.file,detail:f.endpoint,relation:'gửi HTTP'}
   ]:undefined,
   revision:f.javafx?'Mã hiện tại':f.changed?'Bản làm việc':f.rev?.slice(0,7)||'Mã hiện tại'
 }
}
export function Diagram({f,hits,sequence,sequenceLayout,step:given,onStep,initialDetails,sideDetails=false,projectId,before,onSeen,newFiles}){
 const step=given?.root?null:given
 initialDetails??=!!step
 const [pick,set]=useState(step?.key||(f.javafx?'request':f.api?'api':'start'))
 const standalone=f.springOnly||f.backendOnly
 const [drill,setDrill]=useState(()=>step?.key?.startsWith('be|')?step.key.split('|')[1]:standalone?'api':null)
 const [mathSteps,showMathSteps]=useState(false)
 const [mode,switchTo]=useState(3)
 const [filePreview,setFilePreview]=useState(null)
 const [open,reveal]=useState(initialDetails)
 const [stepLabel,setStepLabel]=useState(step?.label||'')
 const {canvas,pan,panned,startPan,moveView,resetView,markPanned}=useDiagramPan(sequence+'|'+(drill||''))
 const schedule=f.verb==='GET'&&f.endpoint==='/schedule/upcoming'&&fileName(f.file)==='StudentSchedulePage.tsx'
 const pannable=!sequence||!!f.api||!!f.sourceGroups?.length
 const expose=()=>reveal(true)
 const keepSelectionVisible=()=>requestAnimationFrame(()=>{
   const host=canvas.current
   const button=host?.querySelector('[aria-pressed=true]')
   if(!button)return
   const viewport=host
   const bounds=viewport.getBoundingClientRect()
   const item=button.getBoundingClientRect()
   if(item.bottom>bounds.bottom-8)viewport.scrollTop+=item.bottom-bounds.bottom+8
   else if(item.top<bounds.top+8)viewport.scrollTop+=item.top-bounds.top-8
   const map=button.closest('.mm-viewport,.seq-scroll')
   if(map){
     const visible=map.getBoundingClientRect()
     const x=item.right>visible.right-12?visible.right-12-item.right:
       item.left<visible.left+12?visible.left+12-item.left:0
     const y=item.bottom>visible.bottom-12?visible.bottom-12-item.bottom:
       item.top<visible.top+12?visible.top+12-item.top:0
     if(x||y){
       moveView(pan.current.x+x,pan.current.y+y)
       markPanned()
     }
   }

 })
 const [below,setBelow]=useState(false)
 useEffect(()=>{
   const host=canvas.current
   if(!host||!sequence)return
   const check=()=>{
     const edge=host.getBoundingClientRect().bottom
     const buttons=host.querySelectorAll('.seq-row button')
     setBelow(!!buttons.length&&buttons[buttons.length-1].getBoundingClientRect().bottom>edge+1)
   }
   const observer=new ResizeObserver(()=>{if(open)keepSelectionVisible();requestAnimationFrame(check)})
   observer.observe(host)
   host.addEventListener('scroll',check)
   host.addEventListener('pointerup',check)
   return ()=>{observer.disconnect();host.removeEventListener('scroll',check);host.removeEventListener('pointerup',check)}
 },[open,sequence,pick])
 const fallback=f.onlyLog&&f.fallback
 const backend=f.backend
 const routeEvidence=backend?[backend.decorator,backend.handler,backend.declaration,backend.imported,backend.registration,...(backend.prefixDefaults||[])]:[]
 const refs={bridge:[f.request,f.registration,f.signature],http:[f.api,...routeEvidence],response:[f.api,backend?.handler,f.ok],rejection:[f.request,f.fail],return:[f.signature,f.api],retry:[f.retry,f.retryButton],request:[f.request,f.signature],start:[f.start],api:[f.request,f.api,...routeEvidence],ok:[f.ok,f.display,f.output],fail:[f.fail,f.errorScope,f.retry,f.retryButton,fallback&&f.display],before:[f.priorError||f.before],output:[f.output,f.display]}
 if(f.javafx){
   refs.start=[f.signature]
   refs.api=[f.signature]
   refs['java-local']=[f.signature]
   const later=test=>[f.signature,...f.javaCalls.filter(edge=>edge.context&&test(edge.context)).map(edge=>edge.call)]
   refs['java-ok']=later(text=>/thành công$/.test(text))
   refs['java-fail']=later(text=>/báo lỗi$/.test(text))
   refs['java-callbacks']=later(text=>!/(thành công|báo lỗi)$/.test(text))
   for(const [i,link] of (f.websocket||[]).entries()){
     refs['ws-'+i]=[...websocketRefs(link),...(link.sendIssues||[]).map(issue=>({...issue,file:link.send.file}))]
     refs['ws-'+i+'-route']=[link.entry,link.route,link.decode,link.registration,link.dispatch,
       ...(link.routerIssues||[]).map(issue=>({...issue,file:link.dispatch.file}))]
     refs['ws-'+i+'-handler']=[link.case,link.handler,...(link.issues||[]).map(issue=>({...issue,file:link.handler.file}))]
     for(const [j,reply] of (link.responses||[]).entries())refs['ws-'+i+'-reply-'+j]=websocketReplyRefs(reply)
   }
   refs.websocket=f.websocket?.flatMap(websocketRefs)
 }
 const errors=new Map()
 function errorRefs(target,issues){
   return (issues||[]).map(issue=>{
     const ref={file:target.file,line:issue.line,code:issue.code}
     const id='java-error/'+ref.file+'/'+ref.line
     errors.set(id,ref)
     refs[id]=[ref]
     return ref
   })
 }
 if(f.javafx)refs.bridge.push(...errorRefs(f.signature,f.signature.issues))
 const callEdges=new Map()
 function indexCalls(edges){
   for(const edge of edges){
     callEdges.set(edge.key,edge)
     refs[edge.key]=[edge.call,edge.target,...errorRefs(edge.target,edge.issues)]
     indexCalls(edge.children)
   }
 }
 indexCalls(f.javaCalls||f.pythonCalls||[])
 if(f.javafx)refs['java-errors']=[...errors.values()]
 f.parts?.forEach((part,i)=>{
   refs['part'+i]=[part.usage,part.source,part.routeBinding,part.routeLookup]
   for(const field of part.fields)refs['part'+i+'-'+field.key]=[field.where,part.usage]
 })
 const sourceRow=key=>{
   const match=/^source-(\d+)-(\d+)(-handler-(\d+)-(\d+))?(-http|-callback-(\d+))?$/.exec(key)
   const row=match&&f.sourceGroups?.[Number(match[4]??match[1])]?.rows[Number(match[5]??match[2])]
   return {row,network:match?.[6]==='-http',callback:match?.[7]}
 }
 const locationsFor=key=>{
   const inside=key.startsWith('be|')&&backendCall(f,key)
   if(inside)return backendLocations(inside).filter(Boolean)
   const {row,network,callback}=sourceRow(key)
   if(row&&callback!==undefined){
     const clicked=row.related?.[Number(callback)]
     return [clicked,row.ref,...(row.related||[]).filter(ref=>ref!==clicked),row.target].filter(Boolean)
   }
   if(row?.http?.querySteps&&network){
     const {http}=row
     return [row.ref,row.target,...http.querySteps,http.contract,http.spring?.decorator,
       ...(http.spring?.refs||[]),http.spring?.handler].filter(Boolean)
   }
   if(row?.http?.transport&&network){
     const {http}=row,spring=http.spring
     return [row.ref,...http.transport,spring?.decorator,...(spring?.refs||[]),spring?.handler].filter(Boolean)
   }
   if(row)return (network?[row.ref,row.target,row.http,row.http?.backend?.handler,row.http?.backend?.decorator,
     ...(row.http?.backend?.prefixDefaults||[])]:
     [row.ref,...(row.related||[]),row.target]).filter(Boolean)
   return (refs[key]||[]).filter(Boolean)
 }
 // Say what each code block is, so several blocks side by side do not look alike.
 const roleOf=ref=>{
   const {row}=sourceRow(pick)
   const http=row?.http?.backend||backend
   return [[row?.ref,row?.binding?'Nơi gắn callback':'Nơi gọi','call'],[row?.target,row?.binding?'Hàm được truyền':'Hàm được gọi','fn'],[row?.http,'Gửi HTTP','http'],
     ...(row?.related||[]).map(ref=>[ref,ref.label,'call']),
     [row?.http?.transport?.[0],'Hàm gửi yêu cầu','http'],[row?.http?.transport?.[1],'Lệnh fetch','http'],
     [row?.http?.spring?.handler,'Hàm Spring Java','server'],[row?.http?.spring?.decorator,'Khai báo tuyến Spring','server'],
     [f.request,'Nơi gọi','call'],[f.signature,f.javafx?'Controller':'Hàm được gọi','fn'],[f.api,'Gửi HTTP','http'],
     ...(row?.http?.querySteps||[]).map(ref=>[ref,ref.label,'http']),[row?.http?.contract,'Hợp đồng OpenAPI','server'],
     [http?.handler,http?.framework==='Spring'?'Hàm Spring Java':'Hàm FastAPI','server'],[http?.decorator,'Khai báo tuyến','server'],[http?.registration,'Đăng ký router','server'],
     [f.ok,'Khi thành công','ok'],[f.fail,'Khi có lỗi','bad']].find(([known])=>known&&known===ref)
 }
 for(const edge of f.edges)refs[dependencyKey(edge)]=[{file:edge.parent,line:edge.line,code:edge.code}]
 const partIndex=/^part(\d+)/.exec(pick)?.[1]
 const part=partIndex==null?null:f.parts[Number(partIndex)]
 const selected=locationsFor(pick).filter((ref,i,list)=>!ref.line||i===list.findIndex(other=>
   other.file===ref.file&&other.line===ref.line&&other.rev===ref.rev&&other.code?.trim()===ref.code?.trim()))
 const calls=part?.calls||selected.flatMap(r=>r.calls||[])
 const uniqueCalls=[...new Map(calls.map(call=>[call.file+'|'+call.line+'|'+call.code,call])).values()]
 const httpSelected=pick==='api'||pick==='http'
 const argumentCalls=(httpSelected?[f.request,f.api]:pick==='request'?[f.request]:selected)
   .map(ref=>ref?.calls?.find(call=>call.code===ref.code))
   .filter(Boolean)
 const opened=drill&&backendCall(f,drill)
 const deeper=!drill&&backendCall(f,pick)
 const gaps=opened?backendGaps(opened):[]
 const sourceHttp=/^source-(\d+)-(\d+)-http$/.exec(pick)
 const sourceBackend=sourceHttp?f.sourceGroups?.[Number(sourceHttp[1])]?.rows[Number(sourceHttp[2])]?.http?.backend:null
 const sourceOrigin=ref=>ref.file.startsWith('@repo/')||sourceBackend?.handler.file.startsWith('@repo/')||opened?.api.querySteps
   ?'Mã hiện tại':pick==='before'?(f.changed?'HEAD':f.rev.slice(0,7)+'^'):origin
 const backendParams=httpSelected?backend?.parameters||[]:sourceBackend?.parameters||[]
 const relatedFiles=[...new Set([
   ...selected.map(r=>r.file),part?.target,part?.source?.file,
   ...uniqueCalls.map(r=>r.file)
 ].filter(Boolean))]
 const badge=path=>{const w=hits.find(v=>v.path===path&&v.active)||hits.find(v=>v.path===path);return w&&<span className={'work-badge'+(w.active?' running':'')}>{w.e.agent} · {w.verb}</span>}
 const overviewPick=f.javafx?pick:(({request:!f.bridge&&f.parts?.length?'api':'request',http:f.bridge?'bridge':'api',response:'api',return:f.bridge?'bridge':'api',rejection:'fail'})[pick]||pick)
 const branches=f.edges.filter(edge=>edge.fresh||hits.some(w=>w.path===edge.target)&&edge.target!==f.api?.file)
 const origin=f.javafx?'Mã hiện tại':f.changed?'Bản làm việc':f.rev.slice(0,7)||'Mã hiện tại'
 const show=(key,label,route,dependency,quiet)=>{
   const name=label||(key==='start'&&schedule?'Lịch học':title(f))
   const locations=locationsFor(key)
   if((key==='api'||key==='http')&&f.api&&!f.bridge&&!f.javafx){
     route=[
       {label:'Giao diện',file:f.file},
       {label:'Dịch vụ HTTP',file:f.api.file,relation:'gọi hàm'},
       {label:backend?'Handler FastAPI':'API',file:backend?.handler.file,detail:f.endpoint,relation:'gửi HTTP'}
     ]
   }
   const inside=backendCall(f,key)
   if(inside)route=backendRoute(inside)
   const edge=callEdges.get(key)
   if(edge)route=[
     {label:edge.caller+'()',file:edge.call.file},
     {label:edge.name+'()',file:edge.target.file,relation:'gọi hàm'}
   ]
   const socket=/^ws-(\d+)(?:-reply-(\d+))?/.exec(key)
   const link=socket&&f.websocket?.[Number(socket[1])]
   if(link)route=[
     {label:'Nơi tạo yêu cầu',file:link.origin.file,ref:link.origin},
     {label:'Gửi gói '+link.packet,file:link.send.file,ref:link.send,relation:'mã hóa và gửi WebSocket'},
     ...(link.handler?[
       {label:'Máy chủ nhận và định tuyến',file:link.route.file,ref:link.route,relation:'qua WebSocket'},
       {label:link.method+'()',file:link.handler.file,ref:link.handler,relation:'khớp mã gói đã đăng ký'},
     ]:[])
   ]
   const reply=link&&socket[2]!=null&&link.responses?.[Number(socket[2])]
   if(reply)route=[
     {label:'Máy chủ gửi '+reply.packet,file:reply.send.file,ref:reply.send,relation:'phản hồi WebSocket'},
     ...(reply.receive?[
       {label:'Máy khách nhận WebSocket',file:reply.receive.file,ref:reply.receive},
       {label:'Dispatcher chọn '+reply.packet,file:reply.clientCase.file,ref:reply.clientCase,relation:'khớp loại gói'},
       {label:reply.method+'()',file:reply.callback.file,ref:reply.callback,relation:'gọi listener đã đăng ký'},
     ]:[])
   ]
   const branch=/^part(\d+)/.exec(key)
   const component=branch?f.parts[Number(branch[1])]:null
   const files=[...new Set([...locations.map(r=>r.file),component?.target,dependency?.target,...(inside&&!inside.item?inside.backend.files:[]),...(route||[]).map(node=>node.file)].filter(Boolean))]
   const edges=f.edges.filter(edge=>edge.target===component?.target||
     files.includes(edge.parent)&&files.includes(edge.target))
   onStep({
     flow:flowKey(f),analysisFlow:f,functionName:title(f),key,label:name,locations,files,edges,route,
     revision:key==='before'?(f.changed?'HEAD':f.rev.slice(0,7)+'^'):origin
   })
   set(key)
   setStepLabel(name)
   if(quiet==='same')return
   switchTo(3)
   if(quiet)return
   expose()
   keepSelectionVisible()
 }
 // The code changed while this diagram is open: keep the same box selected under its new id.
 const drawn=useRef(f)
 useEffect(()=>{
   const old=drawn.current
   if(old===f)return
   drawn.current=f
   if(!step||drill)return
   const name=stepNames(old,title(old)).get(pick)
   const moved=name?[...stepNames(f,title(f))].find(([,text])=>text===name)?.[0]:pick
   // The box is gone: fall back to the whole function instead of a neighbour's code.
   if(moved)show(moved,stepLabel,moved===pick?step.route:null,null,'same')
   else show('start',title(f),null,null,'same')
 },[f])
 // An API opens its own map, so the page map stays small.
 const openBackend=(key,label)=>{
   setDrill(key==='http'?'api':key)
   reveal(false)
   show(key,label,null,null,true)
 }
 const closeBackend=()=>{
   show(drill,opened.client.name+'()',null,null,true)
   setDrill(null)
   reveal(false)
 }
 const showOrOpen=(key,label,...rest)=>backendCall(f,key)?.backend.calls.length?openBackend(key,label):show(key,label,...rest)
 // Details sit beside the map on wide screens, below it on narrow ones.
 const Stage=sideDetails?React.Fragment:'div'
 const stageProps=sideDetails?{}:{className:'map-stage','data-details-open':open}
 const view=<>
 {f.websocket?.length>0&&<div className="drill-bar">
   <details className="backend-evidence-list"><summary>Cần chạy thật · WebSocket</summary>
     <ul>{[...new Set(f.websocket.map(link=>link.runtime))].map(reason=><li key={reason}>{reason}</li>)}</ul>
   </details>
   {f.websocket.some(link=>link.unresolved||link.responses?.some(reply=>reply.unresolved))&&<details className="backend-evidence-list"><summary>Vị trí chưa nối · WebSocket</summary>
     <ul>{f.websocket.flatMap((link,i)=>[
       ...(link.unresolved?[{...link,key:'ws-'+i}]:[]),
       ...(link.responses||[]).flatMap((reply,j)=>reply.unresolved?[{...reply,key:'ws-'+i+'-reply-'+j}]:[])
     ]).map(({key,packet,unresolved})=><li key={key}><button onClick={()=>show(key,packet)}>{packet} · {unresolved}</button></li>)}</ul>
   </details>}
 </div>}
 {!opened&&f.sourceGroups?.some(group=>group.rows.some(row=>row.http?.runtime?.length||row.unresolved))&&
   <div className="drill-bar">
     {['unresolved','runtime'].map(kind=>{
       const entries=f.sourceGroups.flatMap((group,i)=>group.rows.flatMap((row,j)=>{
         const key='source-'+i+'-'+j
         if(kind==='runtime')return (row.http?.runtime||[]).map(note=>({key:key+'-http',label:note.reason}))
         const label=row.unresolved||row.http?.unresolved
         return label?[{key:key+(row.http?'-http':''),label}]:[]
       }))
       return entries.length>0&&<details className="backend-evidence-list" key={kind}>
         <summary>{kind==='runtime'?'Cần chạy thật':'Vị trí chưa nối'} · {entries.length}</summary>
         <ul>{entries.map(({key,label},i)=><li key={i}><button onClick={()=>{show(key,label);reveal(true)}}>{label}</button></li>)}</ul>
       </details>
     })}
   </div>}
 {opened&&<div className="drill-bar">
   {!standalone&&<button type="button" onClick={closeBackend}><ArrowLeft size={15}/>{title(f).split(' · ')[0]}</button>}
   <code title={opened.verb+' '+opened.endpoint}><b>{opened.verb}</b> {opened.endpoint}</code>
   {standalone&&!opened.backend.trigger&&<small>{f.backendAmbiguous?'Có nhiều khai báo API cùng dạng đường dẫn.':'Chưa khớp với lời gọi từ giao diện đang phân tích.'}</small>}
   {gaps.length>0&&<small>{gaps.join(' ')}</small>}
   {opened.backend.framework==='Spring'&&[['unresolved','Vị trí chưa nối'],['runtime','Cần chạy thật']].map(([kind,label])=>{
     const entries=opened.backend[kind]||[]
     return entries.length>0&&<details className="backend-evidence-list" key={kind}><summary>{label} · {entries.length}</summary>
       <ul>{entries.map((entry,i)=><li key={i}>
         <button onClick={()=>show('be|'+opened.source+'|'+kind+'-'+i,entry.reason)}>{shortFile(entry.file)}:{entry.line} · {entry.reason}</button>
       </li>)}</ul></details>
   })}
   {opened.backend.cases?.length>0&&<details className="backend-evidence-list">
     <summary>Nhánh record pattern · {opened.backend.cases.length}</summary>
     <ul>{opened.backend.cases.map((entry,i)=><li key={i}>
       <button onClick={()=>show('be|'+opened.source+'|case-'+i,entry.label)}>{entry.label}</button>
     </li>)}</ul>
   </details>}
   {sequence&&opened.backend.calls.some(entry=>entry.kind==='rule')&&<label><input type="checkbox" checked={mathSteps} onChange={event=>showMathSteps(event.target.checked)}/>Hiện hàm tính toán</label>}
 </div>}
 <Stage {...stageProps}>
 <div className="bm-canvas" ref={canvas} tabIndex={0} aria-label="Vùng sơ đồ"
   onPointerDown={pannable?startPan:undefined}>
 <div className="bm-scaled">
 {sequence?<SequenceMap key={drill||'page'} flow={f} hits={hits} show={show} pick={pick==='api'&&!opened?'http':pick} layout={sequenceLayout} call={opened} rules={mathSteps}/>:opened?<BackendMap key={drill} projectId={projectId} layoutKey={flowKey(f)+'|be|'+opened.verb+' '+opened.endpoint}
   call={opened} hits={hits} show={show} pick={pick===drill?'start':pick} resetView={resetView}/>:<PageMindMap projectId={projectId} layoutKey={flowKey(f)} before={before} onSeen={onSeen} newFiles={newFiles}
   f={f} title={schedule?'Lịch học':title(f)} hits={hits} pick={overviewPick} show={showOrOpen} resetView={resetView}/>}
 {branches.length>0&&<details className="source-imports">
  <summary>Phụ thuộc import ({branches.length})</summary>
  <ul>{branches.map((l,i)=><li key={i}><button title={l.parent+' → '+l.target} onClick={()=>{show(dependencyKey(l),fileName(l.target),null,l);switchTo(3)}}>{fileName(l.parent)} <small>import →</small> {fileName(l.target)} {l.fresh&&<b>Mới so với HEAD</b>}{badge(l.target)}</button></li>)}</ul>
 </details>}
 </div></div>
 <section className="bm-foot" aria-label="Chi tiết bước">
 <header className="bm-foot-head"><strong className={f.javafx?'java-name':undefined}>{open?(stepLabel||title(f)):''}</strong>
 {deeper&&(deeper.backend.calls.length>0||deeper.backend.framework==='Spring')&&<button className="mm-details" onClick={()=>openBackend(pick,stepLabel)}>Xem phần xử lý</button>}
 {sequence&&below&&<button className="mm-details" onClick={()=>{
   const host=canvas.current
   const edge=host.getBoundingClientRect().bottom
   const next=[...host.querySelectorAll('.seq-row button')].find(el=>el.getBoundingClientRect().bottom>edge)
   if(next){moveView(pan.current.x,pan.current.y+edge-next.getBoundingClientRect().bottom-32);markPanned();next.focus({preventScroll:true})}
 }}>↓ Còn bước</button>}
 {panned&&<button className="mm-details bm-reset-view"  onClick={resetView}>Căn lại sơ đồ</button>}
 <button className="mm-details" aria-expanded={open} onClick={()=>open?reveal(false):expose()}><CodeXml size={15}/>{open?'Đóng chi tiết':'Chi tiết'}</button></header>{open&&<div className="bm-foot-content">
 {sideDetails&&<p className="execution-detail-origin">Phân tích mã · Chưa có giá trị ghi từ lượt chạy</p>}
 <div role="group" aria-label="Xem bằng chứng">{[['Mã và tệp',3],['Tham số và hàm',0],['Phụ thuộc',1],['Dữ liệu mẫu',2]].map(([t,i])=><button key={t} aria-pressed={mode===i} onClick={()=>switchTo(i)}>{t}</button>)}</div>
 {mode===0&&<div className="branch-info">
 <div><h3>{part?'Props tại nơi dùng':'Tham số truyền vào'}</h3>
 {part?.props?.length||argumentCalls.length||backendParams.length?<ul>
   {part?.props?.map(arg=><li key={arg.parameter}><code>{arg.parameter} = {arg.value}</code><small>{fileName(arg.file)} · dòng {arg.line}</small></li>)}
   {argumentCalls.map(call=><li key={call.file+':'+call.line+':'+call.callee}><code>{call.callee}({call.args.join(', ')})</code><small>{fileName(call.file)} · dòng {call.line}{call.args.length?'':' · Không có đối số'}</small></li>)}
   {backendParams.map(arg=><li key={arg.line+':'+arg.code}><code>{arg.code}</code><small>Khai báo FastAPI · {fileName(arg.file)} · dòng {arg.line}</small></li>)}
 </ul>:<p>{part?<><code>{part.usage.code}</code><small>{fileName(part.usage.file)} · dòng {part.usage.line}</small></>:
   uniqueCalls.length?'Xem đối số của từng lời gọi bên cạnh.':'Chưa tìm thấy đối số cho bước này trong mã.'}</p>}
 {part?.parameters&&part.parameters.code!=='()'&&<><h4>Khai báo của thành phần</h4>
   <code>{part.parameters.code}</code><small>{fileName(part.parameters.file)} · dòng {part.parameters.line}</small></>}
 </div>
 <div><h3>{part?'Lời gọi trong mã '+part.component:'Hàm được gọi tại bước này'}</h3>
 {uniqueCalls.length?<ul>{uniqueCalls.map(call=><li key={call.file+call.line+call.code}><code>{call.callee}({call.args.join(', ')})</code><small>{fileName(call.file)} · dòng {call.line}{call.definition&&' · khai báo dòng '+call.definition}</small></li>)}</ul>:<p>Không tìm thấy lời gọi trực tiếp trong phần mã này.</p>}
 {part?.definition&&<small>Thành phần {part.component} · {fileName(part.definition.file)} · dòng {part.definition.line}</small>}
 {pick==='api'&&f.signature&&<small>Khai báo · <code>{f.signature.code}</code> · dòng {f.signature.line}</small>}
 </div>
 <div><h3>Tệp liên quan</h3><ul>{relatedFiles.map(file=><li key={file} title={file}><code>{fileName(file)}</code></li>)}</ul></div>
 </div>}
 {mode===3&&<div className="bm-proof">{selected.map(r=><section key={r.file+r.line} className={roleOf(r)&&'role-'+roleOf(r)[2]}><small>{roleOf(r)?<b>{roleOf(r)[1]}</b>:<CodeXml size={16}/>}{shortFile(r.file)} · dòng {r.line} · {sourceOrigin(r)}{projectId&&pick!=='before'&&r.line&&<button type="button" onClick={()=>setFilePreview(r)}>Mở cả tệp</button>}</small><pre><code dangerouslySetInnerHTML={{__html:highlightSource(r.code||'',r.file)}}/></pre></section>)}
 {!selected.length&&<p>Chưa xác định được dòng mã cho phần này.</p>}
 {filePreview&&<SourceFilePreview location={filePreview} projectId={projectId} onClose={()=>setFilePreview(null)}/>}</div>}
 {mode===1&&<div className="bm-chain"><code>{f.file}</code>{f.javafx?<> → <code>{f.controller}.{f.fn}()</code></>:f.bridge?<> → <code>pywebview</code> → <code>{f.signature.file} · {f.fn}()</code></>:f.api&&<> gọi <code>{f.fn}()</code> trong <code>{f.api.file}</code> → <code>{f.verb} {f.endpoint}</code>{backend&&<> → <code>{backend.handler.file} · {backend.name}()</code></>}</>}<div className="work-deps">{f.edges.map((l,i)=><div key={i}>{l.parent} · {l.line} → {l.target} {l.fresh?'(mới)':''}</div>)}</div></div>}
 {mode===2&&<div className="bm-chain">{f.mocks.length?'Thuộc tính giao diện còn tham chiếu biến có tên mock':<div className="mock-state"><b>Chưa tìm thấy dữ liệu mẫu</b><p>Đã xem thuộc tính giao diện → chưa rõ dữ liệu khi chạy.</p><button onClick={()=>switchTo(3)}>Xem nơi gọi</button> <button onClick={()=>switchTo(0)}>Xem tham số</button><details><summary>Phạm vi phân tích</summary>Chưa thấy biến có tên mock trong thuộc tính JSX đã đọc.</details></div>}{f.mocks.map(m=><code key={m}>{m}</code>)}</div>}
 </div>}</section></Stage></>
 return sideDetails?<div className="execution-inspector-layout" data-details-open={open}>{view}</div>:view
}
const groupIcons={'Trang học sinh':GraduationCap,'Trang giáo viên':UserRound,'Luồng HTTP':Globe,'Thành phần':Boxes,'Trang xem thử':Eye}
const mapColors=['#5263b6','#16796e','#a75228','#a13e73','#356a96','#6f5a34']
// Whole project at a glance: groups fold and unfold, a function opens its own map.
function ProjectMap({projectId,name,groups,hitsFor,onChoose}){
 const {canvas,panned,startPan,resetView}=useDiagramPan('project')
 const topics=groups.map(([label,options],i)=>({
   id:'group:'+label,label,Icon:groupIcons[label]||Monitor,color:mapColors[i%mapColors.length],
   sub:options.length+' chức năng'+(options.some(flow=>hitsFor(flow).some(hit=>hit.active))?' · AI đang xử lý':''),
   leaves:options.map(flow=>{
     const hits=hitsFor(flow),hit=hits.find(entry=>entry.active)||hits[0]
     const text=flow.javafx?title(flow):flowOptionLabel(flow).split(' — ').at(-1).replace(/^\/(student|teacher)-/,'')
     return {id:flowKey(flow),label:text,live:!!hit?.active,edited:hits.some(entry=>isSaved(entry.e)),
       hint:[title(flow),flow.file,hit&&hit.e.agent+' · '+hit.verb].filter(Boolean).join(' · ')}
   })
 }))
 // Alternate sides so the large page groups balance each other.
 const ordered=[...topics.filter((_,i)=>i%2===0),...topics.filter((_,i)=>i%2===1)]
 const open=new Set((topics.length>12?[]:topics.slice(0,2)).filter(topic=>topic.leaves.length<=12).map(topic=>topic.id))
 const folded=topics.filter(topic=>!open.has(topic.id)&&!topic.leaves.some(leaf=>leaf.live)).map(topic=>topic.id)
 return <><div className="bm-canvas" ref={canvas} tabIndex={0} aria-label="Sơ đồ toàn dự án" onPointerDown={startPan}>
   <div className="bm-scaled"><MindMap projectId={projectId} layoutKey="@project" topics={ordered} splitAt={Math.ceil(topics.length/2)} title={name} RootIcon={Network}
     rootDetail={groups.reduce((sum,[,options])=>sum+options.length,0)+' chức năng'} caption="Toàn dự án" foldOnTopic dense startFolded={folded}
     show={id=>{if(id!=='start')onChoose(id)}} resetView={resetView}/></div>
 </div>{panned&&<button className="mm-details project-map-reset" onClick={resetView}>Căn lại sơ đồ</button>}</>
}
const saved=new Map()
const savedViews=new Map()
const flowCache=new Map()
export const reviewFlows=project=>flowCache.get(project)?.flows||[]
// The diagrams as first read in this session, so later edits can be pointed out.
const firstSeen=new Map()
function rememberFlows(projectId,flows){
 const seen=firstSeen.get(projectId)||new Map()
 for(const flow of flows||[])if(!seen.has(flowKey(flow)))seen.set(flowKey(flow),flow)
 firstSeen.set(projectId,seen)
}
function ProjectWrites({writes,prefix,go,flow}){
 if(!writes.length)return null
 const matches=flow?new Set(liveHits(flow,writes,prefix).map(h=>h.path)):null
 const local=[],others=[]
 for(const w of writes){
   const path=w.e.action&&prefix&&!w.path.startsWith(prefix)?prefix+w.path:w.path
   if(!matches||matches.has(path))local.push(w)
   else others.push(w)
 }
 const row=({agent,path,status,active,e})=><button type="button" key={JSON.stringify([agent,path])}
   className="live-write-row" data-active={active} onClick={()=>go(1,e)}>
   <i aria-hidden="true"/><strong>{agent}</strong><span>{status}</span>
   <code title={e.action&&prefix&&!path.startsWith(prefix)?prefix+path:path}>{shortFile(path)}</code>
 </button>
 return <section className="live-writes" aria-label="AI sửa tệp trong dự án">
   {!!local.length&&<b>{flow?'Trên sơ đồ này':'Trong dự án'}</b>}
   {local.slice(0,2).map(row)}
   {local.length>2&&<details><summary>+{local.length-2} tệp</summary><div>{local.slice(2).map(row)}</div></details>}
   {!!others.length&&<details><summary>{others.some(w=>w.active)?'AI đang sửa ngoài sơ đồ':'Ngoài sơ đồ này'} · {others.length} tệp</summary><div>{others.map(row)}</div></details>}
 </section>
}

function ProjectSource({index,prefix='',go,onProjectMap}){
 const [query,setQuery]=useState('')
 const [limit,setLimit]=useState(18)
 const rows=index?.rows||[]
 const files=new Set(rows.map(row=>row[0]))
 const term=query.trim().toLowerCase()
 const matches=rows.filter(row=>[row[0],row[1],row[4]].some(part=>part?.toLowerCase().includes(term)))
 return <section className="flow-choices project-source" aria-label="Mã nguồn đã lập chỉ mục">
   <h3>Mã nguồn đã lập chỉ mục</h3>
   <p>{files.size} tệp có hàm · {rows.length} hàm và phương thức</p>
   <button type="button" onClick={onProjectMap}>Mở bản đồ dự án</button>
   {!!rows.length&&<>
     <input type="search" aria-label="Tìm tệp hoặc hàm" placeholder="Tìm tệp, lớp hoặc hàm…" value={query}
       onChange={event=>{setQuery(event.target.value);setLimit(18)}}/>
     {!matches.length&&<p>Không có tệp hoặc hàm khớp.</p>}
     {matches.slice(0,limit).map(([file,fn,line,,owner],i)=>
       <button type="button" key={JSON.stringify([file,line,owner,fn,i])}
         onClick={()=>go(3,{file:prefix+file,fn,line,owner,staticOnly:true})}>
         <strong>{owner?owner+'.':''}{fn}()</strong><small>{prefix+file} · dòng {line}</small>
       </button>)}
     {matches.length>limit&&<button type="button" onClick={()=>setLimit(limit+18)}>Xem thêm · {matches.length-limit} kết quả</button>}
   </>}
 </section>
}

const coverageLabels={all:'Tất cả tệp',diagram:'Có trong sơ đồ',index:'Có chỉ mục hàm',inventory:'Chỉ trong bản đồ tệp',parseError:'Có lỗi đọc cú pháp'}
function CoverageFiles({files,index,flows,prefix,onProjectFile}){
 const [filter,setFilter]=useState('all'),[query,setQuery]=useState(''),[limit,setLimit]=useState(20)
 const status=useMemo(()=>{
   const known=new Set(files.map(([file])=>file))
   const inProject=file=>known.has(file)?file:prefix+file
   const diagram=new Set(flows.flatMap(flow=>[...flowFiles(flow),...Object.keys(flow.hashes||{})]).map(inProject))
   const indexed=new Set((index?.rows||[]).map(row=>inProject(row[0])))
   const errors=new Set(Object.keys(index?.errors||{}).map(inProject))
   return files.map(([file])=>({file,kind:diagram.has(file)?'diagram':indexed.has(file)?'index':'inventory',parseError:errors.has(file)}))
 },[files,index,flows,prefix])
 const counts={diagram:0,index:0,inventory:0}
 for(const {kind} of status)counts[kind]++
 const term=query.trim().toLowerCase()
 const matches=status.filter(({file,kind,parseError})=>(filter==='all'||filter===kind||filter==='parseError'&&parseError)&&file.toLowerCase().includes(term))
 return <div className="project-coverage-files">
   <p>{counts.diagram} tệp có trong sơ đồ · {counts.index} tệp có chỉ mục hàm nhưng chưa vào sơ đồ · {counts.inventory} tệp chỉ được liệt kê
     {status.some(file=>file.parseError)&&' · '+status.filter(file=>file.parseError).length+' tệp có lỗi đọc cú pháp'}</p>
   <small>Đếm theo danh mục dự án hiện tại. Một tệp có trong sơ đồ vẫn có thể còn hàm chưa nối.</small>
   <div className="coverage-filters">
     <input type="search" aria-label="Tìm tệp theo đường dẫn" placeholder="Tìm tệp theo đường dẫn…" value={query}
       onChange={event=>{setQuery(event.target.value);setLimit(20)}}/>
     <select aria-label="Trạng thái đọc tệp" value={filter} onChange={event=>{setFilter(event.target.value);setLimit(20)}}>
       {Object.entries(coverageLabels).map(([kind,label])=><option key={kind} value={kind}>{label}</option>)}
     </select>
   </div>
   <ul>{matches.slice(0,limit).map(({file,kind,parseError})=><li key={file}>
     <button onClick={()=>onProjectFile(file)} title={file}><code>{file}</code><span>{coverageLabels[kind]}{parseError?' · '+coverageLabels.parseError:''}</span></button>
   </li>)}</ul>
   {!matches.length&&<p>Không có tệp khớp.</p>}
   {matches.length>limit&&<button onClick={()=>setLimit(limit+20)}>Xem thêm · còn {matches.length-limit} tệp</button>}
 </div>
}

function ProjectCoverage({files,index,flows,prefix,onProjectFile}){
 const [expanded,expand]=useState(false)
 if(!files||!onProjectFile)return null
 return <details className="project-coverage" onToggle={event=>expand(event.currentTarget.open)}>
   <summary>Phạm vi đọc · {files.length} tệp</summary>
   {expanded&&<CoverageFiles {...{files,index,flows,prefix,onProjectFile}}/>}
 </details>
}

const scanStates={
 ready:'Có sơ đồ',partial:'Đọc được một phần',empty:'Nhận diện được · chưa có sơ đồ',
 unsupported:'Chưa có bộ đọc',blocked:'Thiếu công cụ hoặc bộ đọc báo lỗi'
}
function FrameworkReport({diagnostics,error,onProjectFile,expanded}){
 if(!diagnostics&&!error)return null
 const frameworks=diagnostics?.frameworks||[],notes=diagnostics?.notes||[]
 const names=frameworks.slice(0,3).map(row=>row.label).join(', ')
 const evidenceLink=file=>onProjectFile&&!file.startsWith('@repo/')?<button type="button" onClick={()=>onProjectFile(file)}><code>{file}</code></button>:<code>{file.replace(/^@repo\//,'')}</code>
 return <details className="framework-report" open={expanded||undefined}>
   <summary>Framework{names?' · '+names:''}{frameworks.length>3?' +'+(frameworks.length-3):''}
     {frameworks.some(row=>row.status!=='ready')?' · Có phần chưa đọc':''}</summary>
   <div className="framework-report-content">
     {error&&<p role="status">{typeof error==='string'?error:'Mất kết nối bộ đọc. CodeBranch sẽ thử lại.'}</p>}
     {!frameworks.length&&!error&&<p>Chưa nhận diện framework từ mã hoặc tệp khai báo. Hãy kiểm tra đã mở thư mục gốc chứa mã nguồn. Bạn vẫn có thể xem bản đồ tệp và chỉ mục hàm.</p>}
     {frameworks.map(row=><section key={row.id} className="framework-report-row" data-status={row.status}>
       <strong>{row.label}</strong> <span>{scanStates[row.status]}{row.count>0?' · '+row.count+' mục':''}</span>
       {row.message&&<p>{row.message}</p>}
       <details><summary>Tệp làm căn cứ · {row.evidenceCount}</summary>
         <ul>{row.files.map(file=><li key={file}>{evidenceLink(file)}</li>)}</ul>
         {row.evidenceCount>row.files.length&&<small>Hiện {row.files.length} tệp đầu.</small>}
       </details>
     </section>)}
     {notes.map((note,i)=><p key={note.file||i}>{note.message} {note.file&&evidenceLink(note.file)}</p>)}
   </div>
 </details>
}

export function UnifiedMap({projectId,projectName='Dự án',projectFiles,index,onProjectMap,onProjectFile,items,liveActivity=[],focus,prefix,go,children,businessStep,onBusinessStep,archived,followingLive,onFollowLive,onBusinessZoomReset,onFlowShown,recordedDiagram,recordedRunId,runtimeFlow,onRuntimeFlow}){
 const [data,update]=useState(()=>flowCache.get(projectId)||null)
 const [sequence,setSequence]=useState(()=>savedViews.get(projectId)??false)
 const chooseView=value=>{savedViews.set(projectId,value);setSequence(value)}
 const prompt=items[0]?.review
 const [savedChoice,select]=useState(()=>prompt?'@changes':saved.get(projectId)||'')
 const choice=recordedDiagram?runtimeFlow:savedChoice
 const showingRecorded=recordedDiagram&&runtimeFlow===null
 useEffect(()=>{
   let active=true,timer,cursor=flowCache.get(projectId)?.version
   async function scan(){
     try{
       const r=await window.pywebview.api.business_flows(projectId,cursor)
       if(!active)return
       if(!r.unchanged&&!r.error){
         cursor=r.version
         flowCache.set(projectId,r)
         rememberFlows(projectId,r.flows)
         update(r)
       }else if(r.error){
         cursor=undefined
         update(data=>({...data,error:r.error}))
       }
     }catch{if(active&&!flowCache.has(projectId))update({error:true})}
     if(active)timer=setTimeout(scan,cursor?3500:14000)
   }
   scan()
   return ()=>{active=false;clearTimeout(timer)}
 },[projectId])
 const [flowQuery,setFlowQuery]=useState('')
 const [,redraw]=useState(0)
 const pinnedFlow=recordedDiagram||!savedChoice?null:data?.flows?.find(flow=>flowKey(flow)===savedChoice)||null
 useEffect(()=>{onFlowShown?.(pinnedFlow&&flowStep(pinnedFlow))})
 const writes=projectWrites(liveActivity)
 const writePanel=<ProjectWrites writes={writes} prefix={prefix} go={go}/>
 const latest=data?.flows||[]
 const coverage=<ProjectCoverage files={projectFiles} flows={latest} {...{index,prefix,onProjectFile}}/>
 const frameworkInfo=<FrameworkReport diagnostics={data?.diagnostics} error={data?.error} expanded={!latest.length} onProjectFile={onProjectFile}/>
 // Show the AI map while a turn runs, even before its first edit, and after it edited files.
 const anchor=focus?.task?focus:items[0]
 const scoped=anchor?.task?taskItems(items,anchor):items
 const turnWrites=writes.filter(w=>scoped.includes(w.e))
 const told=recordedDiagram?null:changeStory([],scoped,null,prefix,turnWrites)
 const worked=!!told&&(prompt||told.edited.length>0||followingLive&&turnProgress(scoped,told).running)
 if(!data&&!recordedDiagram&&!worked)return <div className="bm-fallback">{writePanel}
  <div className="map-welcome" role="status"><Sparkles size={26}/><strong>{projectName}</strong>
   <p>Đang dựng sơ đồ chức năng…</p>
   <span>Giao việc trong Chat để theo dõi tệp AI sửa và kết quả kiểm thử.</span>
  </div>
 </div>
 const showChanges=()=>{
   onBusinessStep(null)
   if(!prompt)saved.set(projectId,'@changes')
   select('@changes')
   onFollowLive?.()
 }
 const captured=businessStep?.analysisFlow
 // Keep showing a diagram that left the code, but never an old copy of one that is still there.
 const flows=captured&&!latest.some(f=>flowKey(f)===businessStep.flow)?[...latest,captured]:latest
 if(!flows.length&&!recordedDiagram&&choice!=='@map'&&(worked||choice==='@changes'))return <div className="bm-shell unified-map">
   <div className="bm-head"><button type="button" className="map-home" aria-pressed="true" onClick={showChanges}><Sparkles size={15}/>AI sửa gì</button>
     {data?<button type="button" className="map-home" onClick={()=>{saved.set(projectId,'@map');select('@map')}}>Danh sách hàm</button>:<span>Đang tìm màn hình liên quan…</span>}</div>
   <ChangeMap key={JSON.stringify([anchor?.run,anchor?.task])} projectId={projectId} flows={flows} items={scoped} index={index} prefix={prefix} writes={turnWrites} go={go} screenName={title} onScreen={()=>{}}/>
 </div>
 if(!flows.length&&!recordedDiagram)return <div className="bm-fallback">{choice==='@map'&&<button type="button" className="map-home" onClick={showChanges}><Sparkles size={15}/>AI sửa gì</button>}{writePanel}
   {frameworkInfo}
   {coverage}<ProjectSource index={index} prefix={prefix} go={go} onProjectMap={onProjectMap}/>
   {!!items.length&&<details><summary>Hoạt động AI của lượt</summary>{children}</details>}
 </div>
 const followed=followingLive?latestLiveWrite(items):focus
 const {matches,candidates,work}=locateWork(flows,items,followed,prefix)
 const pinned=flows.findIndex(f=>flowKey(f)===choice)
 const atStep=flows.findIndex(f=>flowKey(f)===businessStep?.flow)
 // A turn that edited files opens on what it changed; any function can still be picked.
 const story=!recordedDiagram&&atStep<0&&(choice==='@changes'||!choice&&worked)
 const i=story?-1:atStep>=0?atStep:pinned>=0?pinned:choice==='@map'?-1:candidates.length===1?candidates[0]:-1
 const choices=(candidates.length>1&&choice!=='@map'?candidates.map(i=>flows[i]):flows).filter(flow=>
   [title(flow),flow.fn,flow.file].some(value=>value?.toLowerCase().includes(flowQuery.trim().toLowerCase())))
   .sort((a,b)=>choiceRank(a)-choiceRank(b))
 const f=flows[i],logged=matches[i]||[]
 const hits=f?[...liveHits(f,writes,prefix).filter(hit=>!logged.some(known=>known.e===hit.e&&known.path===hit.path)),...logged]:logged
 const w=hits.find(hit=>hit.active)||hits[0]
 const screens=new Map()
 for(const flow of flows){
   if(!flow.javafx)continue
   if(!screens.has(flow.file))screens.set(flow.file,[])
   screens.get(flow.file).push(flow)
 }
 const choose=value=>{
   if(recordedDiagram){onRuntimeFlow(value==='@recorded'?null:value);return}
   if(value==='@changes'){showChanges();return}
   const v=value==='@live'?'':value
   if(v&&(!f||flowKey(f)!==v))onBusinessZoomReset?.()
   onBusinessStep(null)
   if(!prompt)saved.set(projectId,v)
   select(v)
   if(!v)onFollowLive?.()
 }
 const routeFlows=flows.filter(flow=>!flow.javafx&&flow.route)
 const isPreview=flow=>flow.file.includes('/(preview)/')||flow.route.split('/').includes('preview')
 const normalRoutes=routeFlows.filter(flow=>!isPreview(flow))
 const appRoutes=normalRoutes.filter(flow=>!/^\/(student|teacher)-/.test(flow.route))
 const subRoutes=new Map()
 for(const flow of appRoutes){
   const segment=flow.route.split('/')[1]
   if(!segment)continue
   if(!subRoutes.has(segment))subRoutes.set(segment,[])
   subRoutes.get(segment).push(flow)
 }
 const routeFamilies=[...subRoutes].filter(([,options])=>options.length>1)
 const groupedRoutes=new Set(routeFamilies.flatMap(([,options])=>options))
 const screenNames=new Map([...screens.keys()].map(file=>[file,fileName(file).replace(/(?:-view)?\.fxml$/i,'').replace(/[-_]/g,' ')]))
 const screenCounts=new Map()
 for(const name of screenNames.values())screenCounts.set(name,(screenCounts.get(name)||0)+1)
 const codeGroups=[
   ['Trang học sinh',normalRoutes.filter(flow=>flow.route.startsWith('/student-'))],
   ['Trang giáo viên',normalRoutes.filter(flow=>flow.route.startsWith('/teacher-'))],
   ['Trang ứng dụng',appRoutes.filter(flow=>!groupedRoutes.has(flow))],
   ...routeFamilies.map(([segment,options])=>['Trang /'+segment,options]),
   ['Tác vụ định kỳ Spring',flows.filter(flow=>flow.backend?.trigger==='scheduled')],
   ['API Spring · chưa nối giao diện',flows.filter(flow=>flow.springOnly&&!flow.backend?.trigger)],
   ['API FastAPI · chưa nối giao diện',flows.filter(flow=>flow.backendOnly&&flow.framework==='fastapi')],
   ['Luồng HTTP',flows.filter(flow=>!flow.springOnly&&!flow.backendOnly&&!flow.route&&!flow.javafx&&!flow.bridge&&flow.verb&&flow.endpoint)],
   ['Thành phần',flows.filter(flow=>!flow.route&&!flow.javafx&&!flow.bridge&&flow.ui5?.route!=='@rootView'&&!(flow.verb&&flow.endpoint))],
   ['Cầu JavaScript → Python',flows.filter(flow=>!flow.route&&flow.bridge)],
   ['Trang xem thử',routeFlows.filter(isPreview)],
   ['Khung ứng dụng OpenUI5',flows.filter(flow=>flow.ui5?.route==='@rootView')]
 ]
 const mapGroups=[...codeGroups.filter(([,options])=>options.length),
   ...[...screens].map(([file,actions])=>[screenNames.get(file).replace(/^./,letter=>letter.toUpperCase())+
     (screenCounts.get(screenNames.get(file))>1?' · '+file.split('/src/')[0].split('/').at(-1):''),actions])]
 const pickerGroups=normalRoutes.length?codeGroups.map(([label,options])=>[label,options.filter(flow=>
   flowKey(flow)===choice||flow.backend?.trigger==='scheduled'||!(flow.backendOnly||flow.springOnly)
 )]):codeGroups
 const searching=!!flowQuery.trim()
 const listed=searching||candidates.length>1&&choice!=='@map'
 return <div className="bm-shell unified-map">
 <div className="bm-head">{recordedDiagram?<GitBranch size={18}/>:<>
 <button type="button" className="map-home" aria-pressed={story} onClick={showChanges}><Sparkles size={15}/>AI sửa gì</button>
 <button type="button" className="map-home" aria-pressed={!story&&!f} onClick={()=>choose('@map')}><Network size={15}/>Sơ đồ chức năng{!!flows.length&&<b className="map-count">{flows.length}</b>}</button></>}<select aria-label="Theo dõi chức năng" title="Chọn luồng để xem" value={showingRecorded?'@recorded':story?'@changes':pinned>=0||choice==='@map'?choice:recordedDiagram?'@unavailable':''} onChange={e=>choose(e.target.value)}>
 {recordedDiagram?<option value="@recorded">Lượt đã ghi{recordedRunId?' · #'+recordedRunId.slice(-6):''}</option>:
   <option value="">{archived?'Theo lượt đã lưu':followingLive?'Tự theo dõi':'Theo bước đang xem'}{f?' — '+flowOptionLabel(f):''}</option>}
 {recordedDiagram&&!data&&<option disabled>Đang đọc sơ đồ từ mã…</option>}
 {recordedDiagram&&data&&!flows.length&&<option disabled>{data.error?'Chưa đọc được sơ đồ từ mã':'Chưa có sơ đồ từ mã'}</option>}
 {recordedDiagram&&!showingRecorded&&pinned<0&&<option value="@unavailable" disabled>Sơ đồ từ mã không còn khả dụng</option>}
 {!recordedDiagram&&<option value="@changes">Chọn một sơ đồ chức năng…</option>}
 {!recordedDiagram&&<option value="@map">Toàn dự án</option>}
 {!recordedDiagram&&(!followingLive||choice==='@map')&&<option value="@live">Tự theo dõi AI đang sửa</option>}
 {pickerGroups.filter(([,options])=>options.length).map(([label,options])=>{
   const names=new Map()
   for(const flow of options){
     const name=flowOptionLabel(flow)
     names.set(name,(names.get(name)||0)+1)
   }
   return <optgroup key={label} label={label}>
     {[...options].sort((a,b)=>flowOptionLabel(a).localeCompare(flowOptionLabel(b),'vi')).map(flow=>{
       const name=flowOptionLabel(flow)
       return <option key={flowKey(flow)} value={flowKey(flow)}>
         {name}{names.get(name)>1&&' — '+flow.file}
       </option>
     })}
   </optgroup>
 })}
 {[...screens].map(([file,actions])=>{
   const labels=new Map()
   for(const action of actions)labels.set(title(action),(labels.get(title(action))||0)+1)
   const screen=screenNames.get(file)
   const location=file.includes('/src/')?file.split('/src/')[0]:file.slice(0,-fileName(file).length-1)
   const group=screen.charAt(0).toUpperCase()+screen.slice(1)
   return <optgroup key={file} label={screenCounts.get(screen)>1&&location?group+' — '+location:group}>
     {actions.map(action=><option key={flowKey(action)} value={flowKey(action)}>
       {title(action)}{labels.get(title(action))>1&&' · dòng '+action.request.line}
     </option>)}
   </optgroup>
 })}</select>
 {!showingRecorded&&f&&<div className="seq-switch" role="group" aria-label="Kiểu sơ đồ">
  <button aria-pressed={!sequence} onClick={()=>chooseView(false)}>Tổng quan</button>
  <button aria-pressed={sequence} onClick={()=>chooseView(true)}>Tuần tự</button>
 </div>}
 {!recordedDiagram&&!story&&<details className="bm-context" name="business-diagram-menu">
  <summary>Hoạt động AI</summary>
  <div className="bm-context-content">
   {w?<button className="work-focus" title={w.path} onClick={()=>go(1,w.e)}>{w.e.agent} · {w.verb} · {fileName(w.path)} ↗</button>:<p>{work.length?'Chưa khớp tệp với nhánh này':'Chưa ghi nhận AI trên nhánh này'}</p>}
   {candidates.length>1&&<small>Tệp dùng chung · {candidates.length} luồng</small>}
   {hits.length>0&&<details className="work-list"><summary>Hoạt động trên tệp · {hits.length}</summary>{hits.map(({path,e,verb},k)=><button key={k} onClick={()=>go(e.action?3:1,e)}>{e.agent} · {verb} · {path} ↗</button>)}</details>}
   {!hits.length&&focus&&<details className="work-list"><summary>Hoạt động AI chưa gắn với sơ đồ này</summary>{children}</details>}
  </div>
 </details>}
 </div>
 {showingRecorded?recordedDiagram:<>
 {!story&&!recordedDiagram&&<ProjectWrites writes={writes} prefix={prefix} go={go} flow={f}/>}
 {archived&&!story&&<p className="business-history-note">{recordedDiagram?'Sơ đồ từ mã hiện tại':'Sơ đồ từ mã hiện tại · Hoạt động AI thuộc lượt đã lưu'}</p>}
 {story?<ChangeMap key={JSON.stringify([anchor?.run,anchor?.task])} projectId={projectId} flows={flows} items={scoped} index={index} prefix={prefix} writes={turnWrites} go={go}
   screenName={flow=>{const name=flowOptionLabel(flow);return flow.javafx?title(flow):name.includes(' — ')?name.split(' — ').at(-1):name}} onScreen={flow=>choose(flowKey(flow))}/>:
 f?<Diagram key={flowKey(f)} f={f} hits={hits} sequence={sequence} step={atStep===i?businessStep:null} onStep={onBusinessStep} projectId={projectId} newFiles={data?.newFiles}
   before={firstSeen.get(projectId)?.get(flowKey(f))} onSeen={()=>{firstSeen.get(projectId)?.set(flowKey(f),f);redraw(n=>n+1)}}/>:<>
   {!archived&&<>{frameworkInfo}{coverage}</>}
   <section className={'flow-choices'+(listed?'':' map-search')} aria-label="Sơ đồ từ mã hiện tại">
     <p>{candidates.length>1&&choice!=='@map'?'Nhiều luồng khớp với thao tác. Chọn luồng để xem.':
       followingLive&&!writes.length&&!followed?'Chọn một chức năng để mở sơ đồ. Chưa ghi nhận AI sửa tệp gần đây.':'Chọn một chức năng để mở sơ đồ.'}</p>
     {flows.some(flow=>flow.javafx||flow.route)&&<input type="search" value={flowQuery} placeholder="Tìm thao tác hoặc màn hình…"
       aria-label="Tìm sơ đồ" onChange={e=>setFlowQuery(e.target.value)}/>}
     {listed&&!choices.length&&<p>Không có sơ đồ khớp.</p>}
     {listed&&choices.map(flow=>
       <button type="button" key={flowKey(flow)} onClick={()=>choose(flowKey(flow))}>
         <strong>{title(flow)}</strong><small>{flow.file}{flow.javafx&&' · '+flow.fn+'()'}{flow.verb&&flow.endpoint&&' · '+flow.verb+' '+flow.endpoint}</small>
       </button>)}
   </section>
   {!listed&&<ProjectMap projectId={projectId} name={projectName} groups={mapGroups} onChoose={choose}
     hitsFor={flow=>matches[flows.indexOf(flow)]||[]}/>}
 </>}
 </>}
 </div>
}
