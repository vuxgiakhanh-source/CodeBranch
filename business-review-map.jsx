import React from 'react'
import {Play,CheckCircle2,GitFork,AlertTriangle,ArrowUpRight,RotateCcw,CornerDownRight,FileCode2,Layers} from 'lucide-react'
import {MindMap,useDiagramPan} from './page-map.jsx'

function Diagram({flow,open}){
 const {file,edit,start,stages,fork,end,side}=flow
 const shapes=[],lines=[]
 const arrow=React.useId().replace(/[^a-z0-9]/gi,'')
 const ink='#6082aa',amber='#ca772d'
 const x=255,y0=35,w=900
 function link(d,color=ink,head=true){
   lines.push(<path key={lines.length} d={d} stroke={color} strokeWidth="1.8" fill="none"
      markerEnd={head?'url(#'+arrow+(color===ink?'blue':'orange')+')':undefined}/>)
 }
 function tag(left,top,label,warn=false){
   shapes.push(<span key={shapes.length} className={'bf-tag'+(warn?' bf-negative':'')} style={{left,top}}>{label}</span>)
 }
 function show(item){
   open({file,edit,at:item.at,title:start.label,[side]:item.label})
 }
 function node(item,left,top,width,tone,Icon){
   shapes.push(<button type="button" key={shapes.length} className={'bf-node bf-'+tone} style={{left,top,width}}
     title={item.label+' · Xem mã'} onClick={()=>show(item)}><Icon size={19}/>{item.label}</button>)
 }
 const down=(left,a,b)=>link('M'+left+' '+(a+23)+'V'+(b-25))
 node(start,x,y0,258,'start',Play)
 let y=y0,lower=0,pass=''
 for(const stage of stages){
   const h=stage.reuse?46:42+stage.exits.reduce((n,item)=>n+(item.label.length>40?54:34),0)
   const top=Math.max(y+94,lower+h/2+14)
   down(x,y,top)
   if(pass)tag(x+25,(y+top)/2,pass)
   y=top
   node(stage,x,y,304,'question',GitFork)
   const color=stage.reuse?ink:amber
   link('M407 '+y+'H521',color)
   tag(465,y-14,stage.no,!stage.reuse)
   if(stage.reuse)node(stage.exits[0],703,y,356,'reuse',RotateCcw)
   else shapes.push(<div key={shapes.length} className="bf-stops" style={{top:y}}>
     <b><AlertTriangle size={16}/> Dừng xử lý nếu</b>
     {stage.exits.map(item=><button key={item.at} onClick={()=>show(item)} title="Xem dòng kiểm tra trong mã">
       <CornerDownRight size={14}/>{item.label}<ArrowUpRight size={14}/></button>)}
   </div>)
   lower=y+h/2
   pass=stage.yes
 }
 if(fork){
   down(x,y,y+94)
   tag(x+25,y+47,pass)
   y+=94
   node(fork,x,y,304,'question',GitFork)
   for(const [dx,label,item] of [[-122,'Có',fork.yes],[122,'Không',fork.no]]){
     const a=x+dx,s=Math.sign(dx)
     link('M'+x+' '+(y+23)+'v14q0 8 '+8*s+' 8h'+106*s+'q'+8*s+' 0 '+8*s+' 8v22')
     tag(x+dx/2,y+45,label)
     node(item,a,y+100,228,'action',CheckCircle2)
     link('M'+a+' '+(y+123)+'v11q0 8 '+(-8*s)+' 8h'+(-114*s),ink,false)
   }
   link('M'+x+' '+(y+142)+'v20')
   y+=187
 }else{
   down(x,y,y+94)
   tag(x+34,y+47,pass)
   y+=94
 }
 node(end,x,y,390,'result',CheckCircle2)
 const h=Math.max(y+38,lower+12)
 return <div className="mm-wrap bf-map">
  <div className="mm-viewport" aria-label="Sơ đồ luồng nghiệp vụ. Cuộn để thu phóng, kéo nền để di chuyển.">
   <div className="mm-surface" style={{'--map-width':w+'px','--map-height':h+'px'}}>
    <div className="mm-art" style={{width:w,height:h}}>
     <svg width={w} height={h} aria-hidden="true"><defs>
      {['blue','orange'].map((name,i)=><marker key={name} id={arrow+name} markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
       <path fill={i?amber:ink} d="M0 0 L7 3.5 L0 7 Z"/>
      </marker>)}
     </defs>{lines}</svg>
     {shapes}
    </div>
   </div>
  </div>
 </div>
}

// For disconnected edits show related concepts, without claiming order.
function TopicMap({group,open,resetView}){
 const buckets=new Map()
 const targets=new Map()
 group.steps.forEach((step,i)=>{
   const label=step.key==='warning'?'Thông báo':step.before&&step.after?'Đã sửa':step.before?'Đã bỏ':'Bổ sung'
   if(!buckets.has(label))buckets.set(label,[])
   const id='step-'+i
   targets.set(id,step)
   const text=step.after||step.before
   buckets.get(label).push({id,label:text.slice(0,34),detail:step.before&&step.after?'Trước · '+step.before:undefined,hint:text,prose:true})
 })
 const topics=[...buckets].map(([label,leaves])=>({id:label,label,leaves,sub:leaves.length+' mục',
   Icon:label==='Thông báo'?AlertTriangle:FileCode2,color:label==='Thông báo'?'#ac5716':label==='Đã bỏ'?'#b73343':'#2061ad'}))
 return <MindMap topics={topics} title={group.title} RootIcon={Layers} wide foldOnTopic resetView={resetView}
   caption="Nhóm theo nội dung · Chưa xác định thứ tự" show={id=>{if(targets.has(id))open(targets.get(id))}}/>
}

export function BusinessReviewMap({group,open,selection}){
 const flows=group.files.flatMap(file=>file.event.edits.flatMap((e,edit)=>
   (e.diagrams||[]).map(d=>({...d,file,edit}))))
   .sort((a,b)=>Number(b.side==='after')-Number(a.side==='after')||b.stages.length-a.stages.length)
 const [pos,set]=React.useState(()=>selection.current.get(group.title)??0)
 const {canvas,startPan,resetView}=useDiagramPan(pos)
 const flow=flows[pos]
 if(!flow&&!group.steps.length)return null
 return <div className="bf-panel" ref={canvas}>
  <div className="bf-tools">
    {!!flows.length&&<select aria-label="Chọn luồng nghiệp vụ" value={pos} onChange={e=>{selection.current.set(group.title,+e.target.value);set(+e.target.value)}}>
     {flows.map((f,i)=><option value={i} key={i}>{f.start.label} · {f.side==='after'?'Sau':'Trước'}{flows.length>1?' ('+(i+1)+'/'+flows.length+')':''}</option>)}
     {!!group.steps.length&&<option value={flows.length}>Tất cả nhánh thay đổi</option>}
    </select>}
    <small>{flow?'Luồng chính và điều kiện trong mã':'Sơ đồ theo nhóm'} · Chưa xác nhận chạy</small>
    <button onClick={resetView}>Căn lại</button>
  </div>
  <div className="bf-stage" onPointerDown={startPan}>
    {flow?<Diagram flow={flow} open={open}/>:<TopicMap group={group} open={open} resetView={resetView}/>}
  </div>
 </div>
}
