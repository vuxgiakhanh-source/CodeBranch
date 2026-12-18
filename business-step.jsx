import React,{useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {Activity,ArrowLeft,ArrowRight,CodeXml,FileCode2,GitBranch,Globe,Monitor,Server} from 'lucide-react'
import {backendCall,backendRoute,locateWork,shortFile,stepDiffs} from './flow-work.mjs'
import {Diagram} from './business.jsx'
import {highlightSource,RecordedDiff} from './engineering.jsx'

function FileLink({file,detail,icon:Icon=FileCode2,onOpen}){
 return <button type="button" className="deep-file" onClick={()=>onOpen(file)} title={file}>
   <Icon size={16} aria-hidden="true"/>
   <span><strong>{detail||file.split('/').at(-1)}</strong><code>{file}</code></span>
 </button>
}

const architectureIcons={ui:Monitor,api:Server,service:Globe,code:CodeXml}
const dashboardLayout={page:[1,2],button:[2,2],hook:[3,2],service:[4,1],api:[5,1],resources:[3,3]}

function DashboardArchitecture({flows,state,onChange,onStepSource}){
 const flow=flows.find(item=>item.id===state.flow)||flows[0]
 const page=state.page
 const active=new Map(flow.route.map(node=>[node.id,node]))
 const shown=page?flows:[flow]
 const nodes=new Map(shown.flatMap(item=>item.route.map(node=>[node.id,active.get(node.id)||node])))
 const node=nodes.get(state.node)||flow.route[0]
 const edges=new Map()
 for(const item of shown){
   item.route.slice(1).forEach((target,i)=>{
     const from=item.route[i].id
     const key=from+'>'+target.id
     const previous=edges.get(key)
     if(!previous||item===flow)edges.set(key,{from,to:target.id,relation:target.relation,active:item===flow})
   })
 }
 const canvas=useRef(null)
 const [paths,setPaths]=useState([])
 const edgeKey=JSON.stringify([...edges.values()])
 useLayoutEffect(()=>{
   const element=canvas.current
   const measure=()=>{
     const bounds=element.getBoundingClientRect()
     const scale=bounds.width/element.offsetWidth||1
     const cards=new Map([...element.querySelectorAll('[data-component]')].map(card=>[card.dataset.component,card.getBoundingClientRect()]))
     setPaths(JSON.parse(edgeKey).map(edge=>{
       const start=cards.get(edge.from),end=cards.get(edge.to)
       const x=(start.right-bounds.left)/scale,y=(start.top+start.height/2-bounds.top)/scale
       const a=(end.left-bounds.left)/scale,b=(end.top+end.height/2-bounds.top)/scale
       const middle=(x+a)/2
       return {...edge,d:`M ${x} ${y} C ${middle} ${y}, ${middle} ${b}, ${a-6} ${b}`,
         arrow:`M ${a-7} ${b-4} L ${a-1} ${b} L ${a-7} ${b+4} Z`}
     }))
   }
   measure()
   const observer=new ResizeObserver(measure)
   observer.observe(element)
   return ()=>observer.disconnect()
 },[edgeKey,page])
 const links=[...edges.values()].filter(edge=>edge.from===node.id||edge.to===node.id)
 return <section className="deep-section deep-architecture dashboard-architecture">
   <div className="architecture-heading">
     <h3>Kiến trúc Trang chủ học sinh</h3>
     <small>Phân tích từ mã · {nodes.size} thành phần · {edges.size} liên kết</small>
   </div>
   <div className="dashboard-architecture-toolbar">
     <div role="group" aria-label="Phạm vi kiến trúc">
       <button type="button" aria-pressed={!page} onClick={()=>onChange({...state,page:false,node:null})}>Theo luồng</button>
       <button type="button" aria-pressed={page} onClick={()=>onChange({...state,page:true,node:null})}>Toàn trang</button>
     </div>
     <label>Luồng <select value={flow.id} onChange={event=>onChange({...state,flow:event.target.value,node:null})}>
       {flows.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}
     </select></label>
   </div>
   <figure className="architecture-canvas dashboard-canvas">
     <figcaption>{flow.label} · {flow.trigger}</figcaption>
     <div className="dashboard-map-scroll" tabIndex={0} aria-label="Sơ đồ thành phần">
       <div ref={canvas} className={'dashboard-map '+(page?'whole-page':'single-flow')}
         style={{'--dashboard-columns':page?5:flow.route.length}}>
         <svg className="dashboard-edges" aria-hidden="true">{paths.map(edge=>
           <g key={edge.from+edge.to} className={edge.active?'active':''}><path d={edge.d}/><path className="arrow" d={edge.arrow}/></g>
         )}</svg>
         {[...nodes.values()].map((entry,i)=>{
           const Icon=architectureIcons[entry.type]
           const [column,row]=page?dashboardLayout[entry.id]:[i+1,1]
           return <button key={entry.id} type="button" data-component={entry.id}
             className={'architecture-node '+entry.type+(active.has(entry.id)?'':' outside-flow')}
             style={{gridColumn:column,gridRow:row}}
             aria-pressed={node.id===entry.id} onClick={()=>onChange({...state,node:entry.id})}>
             <Icon size={18} aria-hidden="true"/><span><small>{entry.label}</small>
               <strong>{entry.ref.file.split('/').at(-1)}</strong></span>
           </button>
         })}
       </div>
     </div>
   </figure>
   <section className="architecture-selection" aria-label="Chi tiết thành phần">
     <div><h3>{node.label}</h3><FileLink file={node.ref.file} detail={'Mở mã nguồn · Dòng '+node.ref.line}
       onOpen={()=>onStepSource(node.ref.file,node.ref)}/></div>
     <dl>{links.map(edge=><React.Fragment key={edge.from+edge.to}>
       <dt>{edge.from===node.id?'Liên kết ra':'Liên kết vào'}</dt>
       <dd>{nodes.get(edge.from===node.id?edge.to:edge.from).label} · {edge.relation}</dd>
     </React.Fragment>)}</dl>
   </section>
 </section>
}

function ComponentCode({node,projectId,onStepSource}){
 const ref=node.ref
 const [context,setContext]=useState(null)
 useEffect(()=>{
   if(!ref?.file||!ref.line||!ref.code||ref.code.includes('\n')||!window.pywebview?.api?.source_code_file)return
   let live=true
   window.pywebview.api.source_code_file(projectId,ref.file).then(result=>{
     if(!live||!result?.text)return
     const lines=result.text.split(/\r?\n/)
     const i=ref.line-1
     if(!lines[i]?.includes(ref.code.trim()))return
     const start=Math.max(0,i-3)
     setContext({ref,start:start+1,code:lines.slice(start,i+5).join('\n')})
   }).catch(()=>{})
   return ()=>{live=false}
 },[projectId,ref])
 const [preview,open]=useState(null)
 const block=(loc,title,ctx)=>{
   const text=(ctx?.code||loc.code||'').replace(/\r/g,'')
   const first=ctx?.start||loc.line
   return <article>
     <header><strong>{title}</strong><span title={loc.file}>{shortFile(loc.file)} · {loc.line}</span>
       <button onClick={()=>open(loc)}>Mở cả tệp</button>
       <button onClick={()=>onStepSource(loc.file,loc)}>Mã nguồn ↗</button>
     </header>
     <pre tabIndex={0}>{text.split('\n').map((line,i)=><code key={i} data-focus={first+i===loc.line}>
       <span>{first+i}</span><span dangerouslySetInnerHTML={{__html:highlightSource(line||' ',loc.file)}}/>
     </code>)}</pre>
   </article>
 }
 return <section className="component-code deep-code">
   <div className="architecture-heading"><h3>{node.label}{node.endpoint?' · '+node.endpoint:''}</h3>
     <small>Đọc từ mã · Chưa có bản ghi chạy cho bước này</small></div>
   {node.caller?.code&&node.caller.line&&block(node.caller,'Nơi gọi')}
   {ref?.code&&ref.line?block(ref,context?.ref===ref?'Mã hiện tại':'Mã đã phân tích',context?.ref===ref?context:null):
     <><p>Chưa xác định được dòng mã của thành phần này.</p>
       {node.file&&<FileLink file={node.file} detail="Mở mã nguồn" onOpen={onStepSource}/>}</>}
   {preview&&<SourceFilePreview location={preview} projectId={projectId} onClose={()=>open(null)}/>}
 </section>
}

function DeepArchitecture({step,onStepSource,projectId,onBusinessStep}){
 const {edges,files}=step
 const call=backendCall(step.analysisFlow,step.key)
 const tables=call&&!call.item?call.backend.tables:[]
 const route=step.route||[]
 const selected=step.componentIndex??0
 const node=route[selected]
 const select=(componentIndex,next=route,table=step.table)=>{
   const refs=next.flatMap(n=>[n.ref,n.caller]).filter(r=>r?.file&&r.line)
   onBusinessStep({...step,componentIndex,route:next,table,sourceFile:next[componentIndex]?.file,
     files:[...new Set([...files,...refs.map(r=>r.file)])],
     locations:[...new Map([...step.locations,...refs].map(r=>[r.file+'|'+r.line,r])).values()]})
 }
 return <section className="deep-section deep-architecture">
   <div className="architecture-heading">
     <h3>Thành phần và liên kết</h3>
     {tables.length>1&&<label>Bảng dữ liệu <select value={step.table||tables[0].name} onChange={e=>{
       const name=e.target.value
       const next=backendRoute({...call,item:'table-'+name})
       select(next.length-1,next,name)
     }}>{tables.map(t=><option key={t.name}>{t.name}</option>)}</select></label>}
     {route.length>0&&<small>{route.length} thành phần · {route.length-1} liên kết trong tuyến</small>}
   </div>
   {route.length>0&&<>
     <figure className="architecture-canvas">
       <figcaption>{step.functionName}</figcaption>
       <div className="deep-route architecture-route" data-long={route.length>6||undefined} style={{'--architecture-columns':route.length}}>
         {route.map((entry,i)=>{
           const type=/Giao diện/.test(entry.label)?'ui':/FastAPI/.test(entry.label)?'api':/HTTP|^API$/.test(entry.label)?'service':'code'
           const Icon=architectureIcons[type]
           return <div className="architecture-stage" key={i}>
             <button className={'architecture-node '+type} type="button" aria-pressed={selected===i}
               onClick={()=>select(i)} title={entry.file||entry.detail}>
               <Icon size={20} aria-hidden="true"/>
               <span><small>{entry.label}</small><strong>{entry.file?shortFile(entry.file):entry.detail||entry.label}</strong></span>
             </button>
             {route[i+1]&&<span className="architecture-connector">
               <small>{route[i+1].relation||'Liên kết'}</small><ArrowRight size={19} aria-hidden="true"/>
             </span>}
           </div>
         })}
       </div>
     </figure>
     <ComponentCode key={JSON.stringify([projectId,step.table,selected])} projectId={projectId} onStepSource={onStepSource}
       node={node.ref?node:{...node,ref:step.locations.find(r=>r.file===node.file)}}/>
   </>}
   {edges.length>0&&<section className="deep-section">
     <h3>Phụ thuộc trong mã</h3>
     <ul className="deep-edges">{edges.map(edge=><li key={edge.parent+'|'+edge.target+'|'+edge.line}>
       <FileLink file={edge.parent} onOpen={onStepSource}/>
       <span className="deep-arrow">import →</span>
       <FileLink file={edge.target} onOpen={onStepSource}/>
     </li>)}</ul>
   </section>}
   {!route.length&&!edges.length&&<p>Chưa xác định được quan hệ gọi trực tiếp tại bước này.</p>}
   {!route.length&&files.length>0&&<section className="deep-section">
     <h3>Tệp liên quan</h3>
     <div className="deep-file-list">{files.map(file=><FileLink key={file} file={file} onOpen={onStepSource}/>)}</div>
   </section>}
 </section>
}

export function SourceFilePreview({location,projectId,onClose}){
 const dialog=useRef(null)
 const marked=useRef(null)
 const [result,setResult]=useState(undefined)
 const lines=useMemo(()=>result?.text.split(/\r?\n/).map(line=>highlightSource(line||' ',location.file)),[result,location.file])
 useLayoutEffect(()=>{
   const opener=document.activeElement
   dialog.current.showModal()
   return ()=>{if(opener?.isConnected)opener.focus()}
 },[])
 useEffect(()=>{
   let active=true
   window.pywebview.api.source_code_file(projectId,location.file)
     .then(file=>{if(active)setResult(file)})
     .catch(()=>{if(active)setResult(null)})
   return ()=>{active=false}
 },[projectId,location.file])
 useLayoutEffect(()=>{marked.current?.scrollIntoView({block:'center'})},[result])
 return <dialog ref={dialog} className="full-source-preview" aria-labelledby="full-source-title"
   onCancel={event=>{event.preventDefault();onClose()}}>
   <div className="full-source-heading">
     <div><h3 id="full-source-title">{location.file}</h3><small>Mã hiện tại · Dòng {location.line}</small></div>
     <button type="button" onClick={onClose}>Đóng</button>
   </div>
   {result?<><pre tabIndex={0} className="full-source-code" aria-label="Nội dung tệp">
     {lines.map((line,i)=>{
       const chosen=i+1===location.line
       return <span key={i} ref={chosen?marked:undefined} className={chosen?'selected-source':undefined}>
         <span aria-hidden="true">{i+1}</span><code dangerouslySetInnerHTML={{__html:line}}/>
       </span>
     })}
   </pre>{result.truncated&&<p>Bản xem trước giới hạn ở 512 KiB đầu tệp.</p>}</>:
     <p role="status">{result===undefined?'Đang đọc tệp…':'Không mở được tệp trong dự án đang xem.'}</p>}
 </dialog>
}

function DeepSource({step,onStepSource,items,focus,prefix,projectId}){
 const selected=step.sourceFile
 const revision=step.analysisFlow.rev
 const canCompare=selected&&revision&&window.pywebview?.api?.source_commit_diff
 const [comparison,setComparison]=useState(null)
 const [filePreview,setFilePreview]=useState(null)
 const requestKey=JSON.stringify([projectId,selected,revision,step.key])
 const current=comparison?.key===requestKey?comparison:null
 async function compare(){
   const request={key:requestKey}
   setComparison(request)
   let result=null
   try{result=await window.pywebview.api.source_commit_diff(projectId,selected,revision)}catch{}
   setComparison(pending=>pending===request?{...request,result}:pending)
 }
 const diffs=stepDiffs(step,items,focus,prefix)
 const locations=[...new Map(step.locations.filter(ref=>!selected||ref.file===selected)
   .map(ref=>[ref.file+'|'+ref.line+'|'+ref.code,ref])).values()]
 return <section className="deep-section">
   <label className="deep-source-filter">Tệp
     <select value={selected||''} disabled={!step.files.length} onChange={event=>onStepSource(event.target.value)}>
       <option value="">{step.files.length?'Tất cả tệp liên quan':'Chưa xác định tệp'}</option>
       {step.files.map(file=><option key={file} value={file}>{file}</option>)}
     </select>
   </label>
   {diffs.length?diffs.map(({path,e},i)=><RecordedDiff key={i} event={e}
     heading={'Thay đổi đã ghi · '+path.split('/').at(-1)+(e.name?' · '+e.name:'')}/>):
     <p>Chưa có diff khớp tệp và phiên bản của bước trong lượt đang xem.</p>}
   {canCompare&&<button type="button" className="deep-git-compare" onClick={compare} disabled={current?.result===undefined&&!!current}>
     So sánh Git · {revision.slice(0,7)} với commit trước
   </button>}
   {current?.result?.diff?<RecordedDiff event={current.result} heading={'Thay đổi Git · '+revision.slice(0,7)}/>:
     current&&<p role="status">{current.result===undefined?'Đang đọc thay đổi Git…':
       current.result?'Tệp không đổi trong commit này.':'Không đọc được bản so sánh Git.'}</p>}
   <h3>Dòng mã liên quan</h3>
   {locations.length?<div className="deep-code">{locations.map((ref,i)=>{
     const open=window.pywebview?.api?.source_code_file&&ref.file&&ref.line
     return <article key={i}>
       <header><CodeXml size={15} aria-hidden="true"/><span>{ref.file}</span><small>Dòng {ref.line}</small>
         {open&&<button type="button" onClick={()=>setFilePreview(ref)}>Mở cả tệp</button>}
       </header>
       <pre tabIndex={0} onClick={open?()=>{if(!window.getSelection()?.toString())setFilePreview(ref)}:undefined}>
         {ref.code?<code dangerouslySetInnerHTML={{__html:highlightSource(ref.code,ref.file)}}/>:
          <code>Chưa có đoạn mã ghi nhận tại vị trí này.</code>}</pre>
     </article>
   })}</div>:<p>Chưa xác định được dòng mã cụ thể{selected?' trong tệp '+selected:''}.</p>}
   {filePreview&&<SourceFilePreview location={filePreview} projectId={projectId} onClose={()=>setFilePreview(null)}/>}
 </section>
}

export function BusinessStepDetail({businessStep:step,layer,go,onStepSource,onBusinessStep,onDashboardChange,items,focus,prefix,projectId}){
 const dashboard=step.analysisFlow.dashboardArchitecture
 const [sequenceLayout,setSequenceLayout]=useState('cards')
 const Icon=[null,Activity,GitBranch,CodeXml][layer]
 const heading=['','Thực thi','Kiến trúc','Mã nguồn'][layer]
 const hits=layer===1?locateWork([step.analysisFlow],items,focus,prefix).matches[0]:[]
 const related=hits.filter(hit=>step.files.includes(hit.path))
 const activity=[...new Map(related.map(hit=>[hit.path+'|'+hit.e.id+'|'+hit.e.time,hit])).values()]
 const execution=layer===1
 return <div className="step-deep step-diagram">
   <div className="deep-content">
     <header className="deep-heading">
       <button type="button" className="deep-back" onClick={()=>go(0)}><ArrowLeft size={15}/> Về sơ đồ</button>
       <div className="deep-selection">
         <div className="deep-icon"><Icon size={21} aria-hidden="true"/></div>
         <div><small>{step.functionName} · {heading}</small><h2>{step.label}</h2></div>
         <span className="deep-origin">Phân tích mã · {step.revision}</span>
       </div>
     </header>
     {execution?<div className="deep-sequence" key={step.flow}>
       <div className="deep-execution-toolbar" role="group" aria-label="Kiểu sơ đồ Thực thi">
         <button type="button" aria-pressed={sequenceLayout==='cards'} onClick={()=>setSequenceLayout('cards')}>Theo bước</button>
         <button type="button" aria-pressed={sequenceLayout==='sequence'} onClick={()=>setSequenceLayout('sequence')}>Tuần tự</button>
       </div>
       {step.analysisFlow.api||step.analysisFlow.sourceGroups?.length?<Diagram f={step.analysisFlow} hits={hits} sequence sequenceLayout={sequenceLayout}
         step={step} onStep={onBusinessStep} projectId={projectId} sideDetails={sequenceLayout==='cards'}/>:
         <div className="bm-canvas deep-execution-empty"><p>Chưa nhận diện được chuỗi lời gọi từ mã của chức năng này.</p></div>}
     </div>:layer===2?dashboard?.length?
       <DashboardArchitecture flows={dashboard} state={step.dashboardState||{}}
         onChange={onDashboardChange} onStepSource={onStepSource}/>:
       <DeepArchitecture key={step.flow+':'+step.key} {...{step,onStepSource,projectId,onBusinessStep}}/>:
       <DeepSource {...{step,onStepSource,items,focus,prefix,projectId}}/>}
   </div>
   {layer===1&&<section className="deep-content deep-section deep-execution-evidence">
       <h3>Thực thi chương trình</h3>
       <p>Chưa có bản ghi thực thi liên kết với bước này.</p>
       <h3>Hoạt động AI trên tệp liên quan</h3>
       {activity.length?<ul className="deep-events">{activity.map(({path,e,verb},i)=><li key={i}>
         <button type="button" onClick={()=>go(1,e)}><span>{e.agent} · {verb}</span><code>{path}</code></button>
       </li>)}</ul>:<p>Chưa ghi nhận hoạt động AI khớp các tệp của bước trong lượt đang xem.</p>}
       {step.files.length>0&&<div className="deep-file-list">{step.files.map(file=>
         <FileLink key={file} file={file} onOpen={onStepSource}/>)}</div>}
   </section>}
 </div>
}
