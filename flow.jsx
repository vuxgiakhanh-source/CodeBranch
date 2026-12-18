import '@fontsource-variable/inter'
import '@fontsource-variable/jetbrains-mono'
import {observationKey,syncObservation,taskItems,evidence,matchingCalls} from './activity.mjs'
import {promptSnapshot,reviewOutcome,reconcileTurn} from './flow-work.mjs'
window.reviewOutcome=reviewOutcome
import {openAudit,closeAudit,finishComparison,takeComparison} from './review-tools.jsx'
window.takeComparison=takeComparison
window.finishComparison=finishComparison
window.openAudit=openAudit
window.closeAudit=closeAudit
window.observations={executionGroups,observationKey,syncObservation,taskItems,evidence,matchingCalls,promptSnapshot,reconcileTurn}
import {UnifiedMap} from './business.jsx'
import {MindMap,useDiagramPan} from './page-map.jsx'
import {BusinessStepDetail} from './business-step.jsx'
import {Engineering} from './engineering.jsx'
import {fileJourney,argumentChanges,journalCopy,stepLook,keySteps,runTitle,activityTree,explainActivity,explainPart,parseDiff,scopeLiveActivity} from './activity.mjs'
window.fileJourney=fileJourney
window.keySteps=keySteps
window.runTitle=runTitle
window.activityTree=activityTree
window.explainActivity=explainActivity
window.explainPart=explainPart
window.parseDiff=parseDiff
window.scopeLiveActivity=scopeLiveActivity
import React, {useEffect, useState, useRef} from 'react'
import {createRoot} from 'react-dom/client'
import {ReactFlow, Handle, Position, MiniMap, BaseEdge, applyNodeChanges} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import './flow-theme.css'
import './studio.css'
import {RefreshCw,ArrowUp,ArrowUpRight,Paperclip,CircleHelp,Database,FileSpreadsheet,Settings,Sparkles,Eye,Globe,NotebookPen,PencilLine,Bell,Pause,Square,EllipsisVertical,Logs,Maximize,ListFilter,Download,CodeXml,History,CheckCircle2,AlertCircle,Play,Bot,Route,Terminal,PanelLeft,PanelTop,GitFork,Search,Network,Braces,Activity,Workflow,Scan,Radio,FoldHorizontal,MessageSquare,
  Folder,FolderOpen,FileCode2,FileText,Monitor,Server,BookOpen,Layers,Settings2,Cloud,FlaskConical} from 'lucide-react'
const icons={RefreshCw,ArrowUp,ArrowUpRight,Paperclip,CircleHelp,Layers,Sparkles,CodeXml,Eye,Globe,NotebookPen,PencilLine,Play,AlertCircle,Bell,Pause,Square,EllipsisVertical,Logs,Maximize,ListFilter,Download,Settings2,FileText,History,Bot,Terminal,Route,BookOpen,PanelLeft,PanelTop,GitFork,Search,Network,Braces,Activity,Workflow,Scan,Radio,FoldHorizontal,FlaskConical,Folder,MessageSquare}
window.argumentChanges=argumentChanges
window.journalCopy=journalCopy
window.stepLook=stepLook
window.stepIcon=(el,e)=>{
 const Icon=icons[stepLook(e)[0]]
 createRoot(el).render(<Icon size={17} strokeWidth={2.2}/>)
}
document.querySelectorAll('[data-icon]').forEach(el=>{
  el.setAttribute('aria-hidden','true')
  const Icon=icons[el.dataset.icon]
  if(Icon)createRoot(el).render(<Icon size={18} strokeWidth={1.8}/>)
})

// Adapted from AgentFlow Live draw-edges.ts and draw-particles.ts, Apache-2.0.
// Copyright 2025 Simon Patole. Changes: SVG paths, horizontal handles,
// finite comet animation on newly active branches, reduced-motion support.
function bezierPoint(t,p0,p1,p2,p3){
  const mt=1-t
  return mt*mt*mt*p0+3*mt*mt*t*p1+3*mt*t*t*p2+t*t*t*p3
}

function Comet({x,y,a,b,u,v,color,repeat}){
  const group=useRef(null)
  useEffect(()=>{
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)return
    const start=performance.now(),dx=u-x,dy=v-y,dist=Math.hypot(dx,dy)||1
    let frame
    function draw(time){
      const t=repeat?((time-start)%1700)/1300:(time-start)/1100
      if(!group.current)return
      if(!repeat&&t>=1.15){group.current.style.opacity=0;return}
      group.current.style.opacity=1
      for(let i=0;i<=8;i++){
        const tt=Math.max(0,Math.min(1,t-i/8*.15))
        const wob=Math.sin(tt*10+time*.003)*3*Math.sin(tt*Math.PI)
        const dot=group.current.children[i]
        dot.setAttribute('cx',bezierPoint(tt,x,a,b,u)-dy/dist*wob)
        dot.setAttribute('cy',bezierPoint(tt,y,y,v,v)+dx/dist*wob)
      }
      frame=requestAnimationFrame(draw)
    }
    frame=requestAnimationFrame(draw)
    return ()=>cancelAnimationFrame(frame)
  },[x,y,a,b,u,v,repeat])
  return <g ref={group} opacity="0" pointerEvents="none">
    {Array.from({length:9},(_,i)=><circle key={i} r={5-i*.5} opacity={1-i/9} fill={color}/>)}
  </g>
}

function BranchEdge({id,sourceX:x,sourceY:y,targetX:u,targetY:v,data}){
  if(data.event?.runtime){
    const color=data.active?'#078464':'#8296ae'
    return <g pointerEvents="none">
      <path d={`M ${x} ${data.railStart} V ${v} H ${u-6}`} fill="none" stroke={color} strokeWidth={1.6}/>
      <path d={`M ${u-8} ${v-4} l7 4 -7 4Z`} fill={color}/>
    </g>
  }
  if(data.sequence){
    const mid=(y+v)/2
    const ink=data.tone==='error'?'#dc4560':data.active?'#3566ed':'#99afcf'
    return <>
      <BaseEdge id={id} path={`M ${x} ${y} C ${x} ${mid} ${u} ${mid} ${u} ${v-5}`} style={{stroke:ink,strokeWidth:1.8}}/>
      <path d={`M ${u-5} ${v-8} l5 7 5 -7Z`} fill={ink}/>
    </>
  }
  const bend=Math.max(25,Math.abs(u-x)*.48)
  const delta=data.left?-bend:bend
  const a=x+delta,b=u-delta
  const path='M '+x+' '+y+' C '+a+' '+y+' '+b+' '+v+' '+u+' '+v
  return <>
    {data.kind&&<path d={'M '+(u-9)+' '+(v-5)+' L '+u+' '+v+' L '+(u-9)+' '+(v+5)+' Z'} fill={data.color}/>}
    <BaseEdge id={id} path={path} style={{stroke:data.active&&!data.kind?'#078464':data.color,strokeWidth:data.active?3.5:2,opacity:data.kind?1:data.active?1:.72}}/>
    {data.active&&<Comet color={data.kind?data.color:'#078464'} repeat={!!data.kind} key={data.stamp} {...{x,y,a,b,u,v}}/>}
  </>
}

function Branch({data}){
  const specific={frontend:Monitor,backend:Server,docs:BookOpen,deploy:Cloud,tests:FlaskConical,'Gốc và cấu hình':Settings2}
  const Icon=['step','test'].includes(data.kind)&&data.event?icons[stepLook(data.event)[0]]:data.kind?({session:Play,execution:CodeXml,agent:Bot,step:Terminal,test:FlaskConical,file:FileCode2}[data.kind]):data.classes==='top'?Layers:data.folder&&!data.file?
    (Object.hasOwn(specific,data.label)?specific[data.label]:data.open?FolderOpen:Folder):
    data.file?(/\.(tsx?|jsx?|py)$/.test(data.label)?FileCode2:FileText):Braces
  return <>
    <Handle id="in" type="target" position={data.event?.runtime?Position.Left:data.sequence?Position.Top:data.left?Position.Right:Position.Left}/>
    <button className={'branch-card '+(data.active?'is-live ':'')+data.classes+(data.toggle?' has-toggle':'')} title={data.title} style={{'--c':data.color}}
      onKeyDown={e=>{if(e.key==='Enter'||e.key===' ')e.stopPropagation()}}
      onClick={e=>{if(e.detail===0){e.stopPropagation();data.click()}}}>
      {data.number&&<span className="step-number">{data.number}</span>}
      {data.event?.runtime?<span className="call-number">#{data.event.order}</span>:<Icon size={34} strokeWidth={1.8}/>}
      {data.kind==='agent'?<div className="actor-copy">
        <b>{data.label}{data.area&&<span> · {data.area}</span>}</b>
        <small>{data.subtitle}</small><strong>{data.summary}</strong>
      </div>:data.event?.runtime?<><div className="call-name">
       <b>{data.stageLabel||data.event.fn+'()'}</b>
       <small>{data.stageLabel?data.event.fn+'() · ':''}{data.subtitle}</small>
      </div><span className={'call-state '+data.tone}>
       {data.event.failed?'Lỗi':data.event.running?'Đang chạy':data.event.elapsed!=null?data.event.elapsed+' ms':data.event.state}
      </span></>:<div><b>{data.label}</b><small>{data.subtitle}</small></div>}
      {data.status&&<span className={'step-status '+data.tone}>{data.status}</span>}
      {!data.sequence&&data.kind&&data.tone==='done' &&<CheckCircle2 className="trace-mark" size={16}/>}
      {!data.sequence&&data.kind&&data.tone==='error'&&<AlertCircle className="trace-mark" size={16}/>}
      {data.folder&&!data.toggle&&<em>{data.open?'−':'+'}</em>}
    </button>
    {data.toggle&&<button className="branch-toggle nodrag nopan" aria-expanded={data.expanded}
      title={data.toggleLabel} onClick={e=>{e.stopPropagation();data.toggle()}}>
      {data.callBranch?<>{data.expanded?'▾':'▸'} {data.children.length}</>:data.toggleLabel}
    </button>}
    <Handle id="right" type="source" position={data.sequence?Position.Bottom:Position.Right} style={data.event?.runtime?{left:14}:undefined}/>
    <Handle id="left" type="source" position={Position.Left}/>
  </>
}
const nodeTypes={branch:Branch},edgeTypes={beam:BranchEdge}
function View({model,api}){
  const [nodes,setNodes]=useState(model.nodes)
  const runtime=!!model.nodes[0]?.data.event?.runtime
  useEffect(()=>setNodes(model.nodes),[model.nodes])
  return <ReactFlow nodes={nodes} edges={model.edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
    onInit={instance=>{api.instance=instance;instance.setViewport(api.target)}}
    onNodesChange={changes=>setNodes(old=>applyNodeChanges(changes,old))}
    onNodeDragStop={(_,node)=>api.positions.set(node.id,node.position)}
    onNodeClick={(_,node)=>node.data.click()}
    onMove={(event,viewport)=>{if(event){api.target=viewport;api.changed(viewport)}}}
    minZoom={.08} maxZoom={2} nodeDragThreshold={5} nodeClickDistance={5}
    nodesDraggable={!runtime} zoomOnScroll zoomOnPinch panOnDrag panOnScroll={false}
    nodesConnectable={false} elementsSelectable={false} deleteKeyCode={null}
    zoomOnDoubleClick={false} onlyRenderVisibleElements={nodes.length>160}>
    {(!nodes[0]?.data.kind||nodes.length>9&&!nodes[0]?.data.sequence)&&<MiniMap pannable zoomable nodeColor={n=>n.data.color} maskColor="#e5edeaa6"
      ariaLabel="Bản đồ thu nhỏ" style={{width:144,height:92}}/>}
  </ReactFlow>
}

window.createBranchFlow=(host,changed)=>{
  const root=createRoot(host)
  const api={positions:new Map(),target:{x:0,y:0,zoom:1},changed}
  return {
    draw(items){
      const nodes=items.map(({id,x,y,...data})=>({
        id,type:'branch',position:api.positions.get(id)||{x,y},data,
        width:data.width||(data.event?.runtime?314:data.kind==='session'?172:216),height:64,ariaLabel:data.label,
        handles:data.event?.runtime?[
          {id:'in',type:'target',position:Position.Left,x:-3,y:29,width:6,height:6},
          {id:'right',type:'source',position:Position.Bottom,x:11,y:61,width:6,height:6}
        ]:data.sequence?[
          {id:'in',type:'target',position:Position.Top,x:data.width/2-3,y:-3,width:6,height:6},
          {id:'right',type:'source',position:Position.Bottom,x:data.width/2-3,y:61,width:6,height:6}
        ]:[
          {id:'in',type:'target',position:data.left?Position.Right:Position.Left,x:data.left?213:-3,y:29,width:6,height:6},
          {id:'right',type:'source',position:Position.Right,x:data.event?.runtime?311:data.kind==='session'?169:213,y:29,width:6,height:6},
          {id:'left',type:'source',position:Position.Left,x:-3,y:29,width:6,height:6}
        ]
      }))
      const edges=items.flatMap(i=>(i.sources||(i.parent?[i.parent]:[])).map((source,index)=>({
        id:'edge-'+index+'-'+i.id,type:'beam',source,target:i.id,sourceHandle:i.left?'left':'right',targetHandle:'in',data:i
      })))
      root.render(<View model={{nodes,edges}} api={api}/>)
    },
    move(x,y,zoom,duration=0){
      api.target={x,y,zoom}
      api.instance?.setViewport(api.target,{duration})
    },
    reset(){api.positions.clear()},
    position(id){return api.positions.get(id)}
  }
}

import {executionGroups} from './activity.mjs'
const useRecordedMap=groups=>groups.length===1&&!groups[0].excel
window.observations.useRecordedMap=useRecordedMap
function TraceOverview(props){
 const {items,layer,go,focus,onSelect}=props
 if(layer>0&&props.businessStep)return <BusinessStepDetail {...props}/>
 if(layer>0&&typeof props.runtimeFlow==='string'&&!focus?.staticOnly)return <div className="step-deep">
   <div className="deep-content"><section className="deep-section">
     <p>Chọn một bước trong sơ đồ từ mã để xem chi tiết.</p>
     <button type="button" className="deep-back" onClick={()=>go(0)}>Về sơ đồ</button>
   </section></div>
 </div>
 if(layer===0&&!items[0]?.runtime&&window.codeBranchDesktop)return <UnifiedMap key={items[0]?.review?.key||props.projectId} {...props}><Engineering {...props}/></UnifiedMap>
 if(layer!==0||!items[0]?.runtime)return <Engineering {...props}/>
 const groups=executionGroups(items)
 const diagram=useRecordedMap(groups)?<RecordedMindMap group={groups[0]} focus={focus} onSelect={onSelect}/>:
   <RecordedPaths groups={groups} focus={focus} go={go} onSelect={onSelect}/>
 return window.codeBranchDesktop?<UnifiedMap key={props.projectId} {...props} recordedDiagram={diagram}/>:diagram
}

function RecordedPaths({groups,focus,go,onSelect}){
 const group=groups.find(g=>g.calls.includes(focus))
 let step=focus
 while(group&&step&&step!==group.root&&!group.steps.some(s=>s.calls.includes(step))){
   step=group.calls.find(c=>c.id===step.parentCall&&c.order<step.order)
 }
 const representative=group?.steps.find(s=>s.calls.includes(step))?.event||step
 return <div className="run-overview"><BusinessMap groups={groups} go={go} focus={representative} onSelect={onSelect}/></div>
}

function RecordedMindMap({group,focus,onSelect}){
 const {root,calls,steps,outcome}=group
 const {canvas,startPan,resetView}=useDiagramPan(root.run)
 const schedule=root.fn==='get_upcoming_session'&&root.file?.endsWith('/schedule/student/upcoming/router.py')
 const label=call=>{
   if(schedule){
     if(call.fn==='get_upcoming_session'&&call.parentCall===root.id)return 'Xử lý lịch học'
     if(call.fn==='get_student_grade')return 'Tra khối lớp'
     if(call.fn==='get_first_unfinished_assignment')return 'Tìm buổi học chưa hoàn thành'
   }
   return steps.find(step=>step.event===call)?.label||call.fn+'()'
 }
 const ancestors=new Set()
 const byId=new Map(calls.map(call=>[call.id,call]))
 for(let call=byId.get(focus?.id);call&&!ancestors.has(call.id);call=byId.get(call.parentCall)){
   ancestors.add(call.id)
 }
 const colors=['#5263b6','#16796e','#a75228','#a13e73']
 const topics=calls.filter(call=>call.parentCall===root.id).map((call,i)=>{
   const children=calls.filter(child=>child.parentCall===call.id)
   const selected=ancestors.has(call.id)?byId.get(focus?.id):null
   const visible=children.slice(0,5)
   if(selected&&selected!==call&&!visible.includes(selected))visible.push(selected)
   return {id:'call-'+call.id,label:label(call),Icon:CodeXml,color:colors[i%colors.length],
     sub:'#'+call.order+' · '+call.file.split('/').at(-1),
     leaves:visible.map(child=>({id:'call-'+child.id,label:label(child)}))}
 })
 topics.push({id:'outcome',label:'Kết quả handler',Icon:root.failed?AlertCircle:CheckCircle2,
   color:root.failed?'#a13e73':'#16796e',sub:root.result==='•••'?'Đã trả về · Giá trị đã che':outcome,leaves:[]})
 const pick=focus?.id===root.id?'start':focus?'call-'+focus.id:undefined
 const show=id=>onSelect(id==='start'||id==='outcome'?root:byId.get(id.slice(5)))
 return <div className="bm-canvas recorded-map" ref={canvas} onPointerDown={startPan}>
   <MindMap topics={topics} title={schedule?'Lịch học sắp tới':group.title} RootIcon={Play}
     caption={calls.length+' lời gọi đã ghi'} pick={pick} show={show} resetView={resetView}/>
 </div>
}
import {PythonCallPreview} from './python-trace.jsx'
window.createPythonCallPreview=(host,flow)=>createRoot(host).render(<PythonCallPreview flow={flow}/>)

window.createOverview=host=>{
 const root=createRoot(host)
 return props=>root.render(props?<TraceOverview key={!props.archived&&props.layer===0?props.projectId:props.focus?.run+'-'+props.layer} {...props}/>:null)
}

const savedFilters=new Map()
function BusinessMap({groups,go,focus,onSelect}){
 const [zoom,setZoom]=useState(1)
 const scroller=useRef(null)
 useEffect(()=>{
   const el=scroller.current
   const wheel=e=>{
     if(!e.deltaY)return
     e.preventDefault()
     setZoom(v=>Math.max(.25,Math.min(2,v*Math.exp(-e.deltaY*.0015))))
   }
   el.addEventListener('wheel',wheel,{passive:false})
   return ()=>el.removeEventListener('wheel',wheel)
 },[])
 const [overflow,setOverflow]=useState(false)
 const run=groups[0]?.root.run
 const [filter,changeFilter]=useState(()=>groups.findIndex(g=>g.root.id===savedFilters.get(run)))
 function setFilter(index){
   if(index<0)savedFilters.delete(run)
   else savedFilters.set(run,groups[index].root.id)
   changeFilter(index)
 }
 useEffect(()=>{
   if(filter>=0&&!groups[filter]?.calls.includes(focus))setFilter(-1)
 },[focus,filter])
 useEffect(()=>{
   const el=scroller.current
   const fit=()=>setZoom(Math.max(.78,Math.min(1,(el.clientWidth-12)/width,(el.clientHeight-16)/height)))
   const observer=new ResizeObserver(fit)
   observer.observe(el)
   return ()=>observer.disconnect()
 },[])
 const root={label:groups.every(g=>g.title===groups[0].title)?groups[0].title:'Các lượt chạy',links:new Map(),refs:[]}
 groups.forEach((g,i)=>{
   let node=root
   node.refs.push({i,event:g.root})
   const steps=g.steps.filter(s=>s.event!==g.root)
   if(!steps.length)steps.push({label:'Không ghi nhận hàm con',event:g.root,leaf:true})
   if(g.steps.at(-1).event.fn!=='insert'||g.outcome!=='Đã gọi hàm lưu')steps.push({label:g.outcome,event:g.root,end:true})
   for(const step of steps){
     const key=JSON.stringify([step.end,step.label,step.event.fn,step.event.file])
     if(!node.links.has(key))node.links.set(key,{...step,refs:[],links:new Map()})
     node=node.links.get(key)
     node.refs.push({i,event:step.event})
   }
 })
 const nodes=[],edges=[]
 let leaves=0
 function visit(n,y){
   n.y=y
   nodes.push(n)
   const kids=[...n.links.values()]
   n.split=kids.length>1
   if(!kids.length)n.x=205+leaves++*410
   else{
     for(const child of kids){
       visit(child,y+(n.split?130:100))
       edges.push([n,child])
     }
     n.x=(kids[0].x+kids.at(-1).x)/2
   }
 }
 visit(root,48)
 const width=leaves*410,height=Math.max(...nodes.map(n=>n.y))+38
 useEffect(()=>{
   const el=scroller.current
   const check=()=>setOverflow(el.scrollHeight>el.clientHeight+1||el.scrollWidth>el.clientWidth+1)
   const observer=new ResizeObserver(check)
   observer.observe(el)
   check()
   return ()=>observer.disconnect()
 },[zoom,width,height])
 const refs=n=>n.refs.filter(r=>filter<0||r.i===filter)
 const find=n=>refs(n).find(r=>r.event.id===focus?.id)||refs(n)[0]
 const label=n=>'Lượt '+n.refs.map(r=>r.i+1).join(', ')
 return <div className="business-map">
  <div className="map-switch">{['Tất cả',...groups.map((_,i)=>'Lượt '+(i+1))].map((s,i)=>
    <button key={s} aria-pressed={filter===i-1} onClick={()=>{setFilter(i-1);if(i)onSelect(groups[i-1].steps[0].event)}}>{s}</button>)}</div>
  <div className="map-tools"><button aria-label="Thu nhỏ" onClick={()=>setZoom(Math.max(.25,zoom-.1))}>−</button><button title="Đặt lại" onClick={()=>setZoom(1)}>{Math.round(zoom*100)}%</button><button aria-label="Phóng to" onClick={()=>setZoom(Math.min(2,zoom+.1))}>+</button><button title="Vừa khung" onClick={()=>{const el=scroller.current;setZoom(Math.min(1,(el.clientWidth-12)/width,(el.clientHeight-16)/height));el.scrollTo(0,0)}}><Maximize size={16}/></button></div>
  <div className="branch-context"><strong>{filter<0?groups.length+' lượt chạy':'Lượt '+(filter+1)} · {(filter<0?groups.flatMap(g=>g.calls):groups[filter]?.calls||[]).length} lời gọi</strong><span>Nhánh theo lời gọi đã ghi · Tên bước diễn giải từ mã</span></div>
  <div ref={scroller} className="map-scroll">
  <svg className="diagram" style={{width:width*zoom,height:height*zoom}} viewBox={`0 0 ${width} ${height}`} aria-label="Sơ đồ các đường đi đã ghi nhận">
   <defs><marker id="arrow-map" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0 0L7 3.5L0 7Z" fill="#52778d"/></marker></defs>
   {edges.map(([p,n],i)=>{
     const y=p.y+32,bottom=n.y-36,mid=y+20
     const path=`M${p.x} ${y} V${mid} H${n.x} V${bottom}`
     const lx=n.x,ly=mid
     const side=Math.sign(n.x-p.x)
     return <g key={i} opacity={find(n)?1:.16}>
       <path d={path} stroke="#52778d" strokeWidth="1.7" fill="none" markerEnd="url(#arrow-map)"/>
       {p.split&&<g><rect x={lx-42} y={ly-12} width="84" height="24" rx="12" fill={side<0?'#dbf8ef':'#e8e4ff'}/><text x={lx} y={ly+4} textAnchor="middle" fontSize="12" fontWeight="600">{n.refs.length>3?n.refs.length+' lượt':label(n)}</text></g>}
     </g>
   })}
   {nodes.map((n,i)=>{
     const target=find(n),start=n===root,done=n.end
     const Icon=start?Play:done?Square:n.event.fn==='insert'?Database:n.event.fn==='read_rows'?FileSpreadsheet:n.event.fn==='hash_password'?Settings:CodeXml
     const event=target?.event||n.refs[0].event
     const hint=done?'Kết quả của '+event.fn+'()':n.leaf?'Trong phạm vi ghi':event.fn+'()'
     const active=target&&n.refs.some(r=>r.event.id===focus?.id)&&!done&&!n.leaf
     return <g key={i} transform={`translate(${n.x} ${n.y})`} opacity={target?1:.26}>
      <foreignObject x="-148" y="-32" width="296" height="64">
       <button disabled={!target} className={'map-node '+(target?.event.failed?'error ':target?.event.running?'running ':'')+(active?'current ':'')+(start?'start':done?'end':'')} title={label(n)+' · Bấm đúp để xem thực thi'} onClick={()=>window.innerWidth<=1000?go(1,target.event):onSelect(target.event)} onDoubleClick={()=>go(1,target.event)}>
        {<i className={Icon===FileSpreadsheet?'excel':''}><Icon size={23}/></i>}
        <span><b>{n.label}</b><small>{hint}</small></span>
        {!start&&!done&&!n.leaf&&target&&!target.event.running&&(target.event.failed?<AlertCircle color="#c73850" size={17}/>:<CheckCircle2 color="#0aae6c" size={17}/>)}
       </button>
      </foreignObject>
     </g>
   })}
  </svg></div>
  {overflow&&<svg className="map-mini" viewBox={`0 0 ${width} ${height}`} onClick={e=>{
   const rect=e.currentTarget.getBoundingClientRect(),el=scroller.current
   el.scrollTo({top:(e.clientY-rect.top)/rect.height*el.scrollHeight-el.clientHeight/2,left:(e.clientX-rect.left)/rect.width*el.scrollWidth-el.clientWidth/2})
  }}>{edges.map(([p,n],i)=><path key={i} d={`M${p.x} ${p.y} V${n.y-50} H${n.x} V${n.y}`} stroke="#a899df" strokeWidth="7" fill="none"/>)}
  {nodes.map((n,i)=><rect key={i} x={n.x-140} y={n.y-31} width="280" height="62" rx="22" fill={n.end||!i?'#b3eadf':n.split?'#ffe5ae':'#d6d1ff'}/>)}</svg>}
 </div>
}
function NodeInfo({event,items,tab,go}){
 if(!event||!items||tab===1)return null
 const g=executionGroups(items).find(a=>a.calls.includes(event))
 if(!g)return null
 const at=g.calls.indexOf(event),step=g.steps.find(s=>s.calls.includes(event))
 const files=[...new Set(g.calls.map(c=>c.file))]
 const status=event.failed?'Ngoại lệ':event.running?'Đang chạy':event.state
 return <>
  <section><h3><Workflow size={17}/>Bước đang chọn <small>{status}</small></h3>
    <div className="chosen-call"><FileCode2 size={26}/><div><b>{step?.label||(event===g.root&&g.excel?'Nhận tệp Excel':event.fn+'()')}</b><span>{event.fn}() · #{event.order}</span></div></div>
    <div className="progress-call"><span>Lượt {executionGroups(items).findIndex(a=>a.root===g.root)+1}</span><span>Gọi thứ {at+1} trong {g.calls.length}</span></div>
    <div className="run-data"><span>Bắt đầu</span><b>{new Date(event.time).toLocaleTimeString('vi-VN')}</b></div>
    <div className="run-data"><span>Thời gian chạy</span><b>{event.elapsed!=null?event.elapsed+' ms':'—'}</b></div>
    <button className="chosen-call source-link" title={event.file} onClick={()=>go(3,event)}><FileCode2 size={17}/>{event.file.split('/').at(-1)} · dòng {event.line}</button>
  </section>
  <section>
   <details open><summary>Đầu vào · {event.arguments?.length??0}</summary>{event.arguments?.length?event.arguments.map((a,i)=><p key={i}>{a.name} · {a.value}</p>):<p>Không ghi nhận tham số</p>}</details>
   <details open><summary>Đầu ra</summary><p>{event.result??status}</p></details>
   <details><summary>Tệp trong lượt · {files.length}</summary>{files.map(path=><button className="dock-log" key={path} title={path} onClick={()=>go(3,g.calls.find(c=>c.file===path))}>{path.split('/').at(-1)}</button>)}</details>
  </section>
 </>
}
window.createNodeInfo=host=>{const root=createRoot(host);return props=>root.render(<NodeInfo {...props}/>)}
