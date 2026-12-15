import React,{useState,useRef,useLayoutEffect} from 'react'
import {GraduationCap,ChartNoAxesCombined,CalendarDays,Files,ListChecks,UserRound,Boxes,Minus,Plus,Expand,ChevronsUpDown} from 'lucide-react'

const kinds={
 KpiStatCards:['Kết quả học tập',ChartNoAxesCombined,'#5164dc',['averageScore','pendingAssignments','streak']],
 TaskListCard:['Việc cần làm',ListChecks,'#d35421',['subjectTopic','dueDate','statusLabel','isCompleted']],
 MiniCalendarCard:['Lịch học',CalendarDays,'#088477',['day','isSelected','hasEventDot']],
 RecentDocumentsCard:['Tài liệu mới',Files,'#bc3984',['title','format','size','date']]
}
const labels={averageScore:'Điểm trung bình',pendingAssignments:'Bài cần nộp',streak:'Chuỗi ngày học',subjectTopic:'Môn và chủ đề',dueDate:'Hạn nộp bài',statusLabel:'Trạng thái',isCompleted:'Đã hoàn thành?',day:'Ngày trong tháng',isSelected:'Ngày đang chọn',hasEventDot:'Ngày có sự kiện',title:'Tên tài liệu',format:'Định dạng',size:'Dung lượng',date:'Ngày đăng'}
export function PageMindMap({f,hits,show,pick}){
 const [fold,toggle]=useState(new Set())
 const [positions,setPositions]=useState({})
 const art=useRef(null)
 const gesture=useRef(null)
 const suppressClick=useRef(false)
 const frame=useRef(null)
 const [width,measure]=useState(1050)
 useLayoutEffect(()=>{
   const ro=new ResizeObserver(([e])=>measure(e.contentRect.width))
   ro.observe(frame.current)
   return ()=>ro.disconnect()
 },[])
 const branches=f.parts.map((p,i)=>{
   const [label,Icon,color,keys]=kinds[p.component]||[p.component,Boxes,'#306aae',p.fields.map(v=>v.key).slice(0,4)]
   return {id:'part'+i,label,Icon,color,sub:'Dữ liệu mẫu',file:p.target,leaves:keys.filter(k=>p.fields.some(v=>v.key===k)).map(k=>({id:'part'+i+'-'+k,label:labels[k]||k}))}
 })
 const profile={id:'api',label:f.profile?'Hồ sơ cá nhân':f.fn,Icon:UserRound,color:'#7940df',sub:f.verb+' '+f.endpoint+(f.timeoutMs?' · '+f.timeoutMs/1000+' giây':''),file:f.api.file,leaves:[
   {id:'ok',label:f.profile?'Hiện tên học sinh':'Nhận kết quả',color:'#088477'},
   {id:'fail',label:f.retry?'Lỗi · Thử lại':f.onlyLog?'Lỗi · Ghi nhật ký':'Xử lý lỗi',color:'#ce492c'},
   ...(f.priorError?[{id:'before',label:'Trước khi sửa',muted:true}]:[])
 ]}
 const sides=[branches.slice(0,Math.ceil(branches.length/2)),[profile,...branches.slice(Math.ceil(branches.length/2))]]
 const rows=sides.map(list=>list.map(b=>({...b,height:fold.has(b.id)?100:Math.max(116,b.leaves.length*46+20)})))
 const H=Math.max(524,...rows.map(list=>list.reduce((a,b)=>a+b.height,0)+26))
 const W=1130,scale=Math.max(.76,Math.min(1.22,width/W))
 const wires=[],buttons=[]
 const mark=file=>hits.find(v=>v.path===file&&v.active)||hits.find(v=>v.path===file)
 const tag=file=>{const w=mark(file);return w&&<em className={w.active?'running work-badge':''}>{w.e.agent} · {w.verb}</em>}
 const curve=(x,y,x2,y2)=>'M'+x+' '+y+' C'+(x+(x2-x)*.54)+' '+y+' '+(x2-(x2-x)*.48)+' '+y2+' '+x2+' '+y2
 function position(id,x,y,halfWidth=83){
   const offset=positions[id]||{x:0,y:0}
   return {x:Math.max(halfWidth+4,Math.min(W-halfWidth-4,x+offset.x)),
     y:Math.max(42,Math.min(H-42,y+offset.y))}
 }
 function dragNode(id,label){
   return {
     onPointerDown(event){
       if(event.button!==0)return
       suppressClick.current=false
       const rect=art.current.getBoundingClientRect()
       gesture.current={id,pointer:event.pointerId,startX:event.clientX,startY:event.clientY,
         ratio:rect.width/W,offset:positions[id]||{x:0,y:0},moved:false}
       event.currentTarget.setPointerCapture(event.pointerId)
     },
     onPointerMove(event){
       const g=gesture.current
       if(!g||g.id!==id||g.pointer!==event.pointerId)return
       const dx=event.clientX-g.startX,dy=event.clientY-g.startY
       if(!g.moved&&Math.hypot(dx,dy)<5)return
       g.moved=true
       setPositions(prev=>({...prev,[id]:{x:g.offset.x+dx/g.ratio,y:g.offset.y+dy/g.ratio}}))
     },
     onLostPointerCapture(){
       suppressClick.current=!!gesture.current?.moved
       gesture.current=null
     },
     onClick(event){
       if(event.detail&&suppressClick.current){suppressClick.current=false;return}
       show(id,label)
     }
   }
 }
 const root=position('start',W/2,H/2,97)
 const groupNames=branches.map(b=>b.id).concat('api')
 rows.forEach((list,side)=>{
   const dir=side?1:-1,mid=W/2
   let y=13
   const gap=(H-26-list.reduce((a,b)=>a+b.height,0))/list.length
   list.forEach(b=>{
     const cy=y+(b.height+gap)/2,x=mid+dir*230,leafX=mid+dir*467
     y+=b.height+gap
     const closed=fold.has(b.id),Icon=b.Icon
     const topic=position(b.id,x,cy,91)
     const style={left:topic.x,top:topic.y,'--ink-map':b.color}
     wires.push(<path key={b.id} d={curve(root.x+dir*60,root.y,topic.x-dir*72,topic.y)} stroke={b.color} strokeWidth={4} className={mark(b.file)?.active?'ai-wire':undefined}/>)
     buttons.push(<div key={b.id} style={style} className="mm-group">
       <button className={mark(b.file)?.active?"mm-topic ai-touch":"mm-topic"} aria-pressed={pick===b.id} {...dragNode(b.id,b.label)}><Icon size={21}/><span><strong>{b.label}</strong><small>{b.sub}</small>{tag(b.file)}</span></button>
       {!!b.leaves.length&&<button className="mm-toggle" style={{[side?'right':'left']:-11}} aria-label={(closed?'Mở ':'Thu ')+b.label} aria-expanded={!closed} onClick={()=>{const next=new Set(fold);if(closed)next.delete(b.id);else next.add(b.id);toggle(next)}}>{closed?<Plus size={14}/>:<Minus size={14}/>}</button>}
     </div>)
     if(closed)return
     b.leaves.forEach((l,j)=>{
       const ly=cy+(j-(b.leaves.length-1)/2)*46,color=l.color||b.color
       const leaf=position(l.id,leafX,ly)
       wires.push(<path key={l.id} d={curve(topic.x+dir*88,topic.y,leaf.x-dir*83,leaf.y)} stroke={color} strokeWidth={2} strokeDasharray={l.muted?'4 5':undefined}/>)
       buttons.push(<button key={l.id} className="mm-leaf" style={{left:leaf.x,top:leaf.y,'--ink-map':color}} {...dragNode(l.id,l.label)} aria-pressed={pick===l.id}>{l.label}</button>)
     })
   })
 })
 const center=()=>{const el=frame.current;el.scrollLeft=(el.scrollWidth-el.clientWidth)/2}
 useLayoutEffect(center,[scale])
 return <div className="mm-wrap">
   <div className="mm-controls"><span>Phân tích mã · {groupNames.length} nhánh</span><button onClick={()=>toggle(fold.size?new Set():new Set(groupNames))}><ChevronsUpDown size={15}/>{fold.size?'Mở tất cả':'Thu gọn'}</button><button onClick={()=>{setPositions({});center()}} aria-label="Đặt lại bố cục" title="Đặt lại bố cục"><Expand size={15}/>Đặt lại bố cục</button></div>
   <div ref={frame} className="mm-viewport" onPointerDown={e=>{if(e.target.closest('button')||e.button!==0)return;const el=e.currentTarget;el.setPointerCapture(e.pointerId);el.dataset.drag=e.clientX+el.scrollLeft}} onPointerMove={e=>{const el=e.currentTarget;if(el.hasPointerCapture(e.pointerId)&&el.dataset.drag)el.scrollLeft=Number(el.dataset.drag)-e.clientX}} onLostPointerCapture={e=>delete e.currentTarget.dataset.drag}>
    <div style={{height:H*scale,width:W*scale,margin:'auto',position:'relative'}}>
    <div ref={art} className="mm-art" style={{width:W,height:H,transform:'scale('+scale+')'}}>
     <svg width={W} height={H} fill="none" strokeLinecap="round" aria-hidden="true">{wires}</svg>
     {buttons}
     <button className={mark(f.file)?.active?"mm-root ai-touch":"mm-root"} style={{top:root.y,left:root.x}} aria-pressed={pick==='start'} {...dragNode('start')}><GraduationCap size={32}/><strong>{f.profile&&/StudentDashboard/.test(f.file)?'Trang học sinh':f.file.split('/').at(-1).split('.')[0]}</strong><small>Trang tổng quan</small>{tag(f.file)}</button>
    </div></div>
   </div>
 </div>
}
