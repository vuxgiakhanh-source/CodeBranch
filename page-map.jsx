import React,{useState,useRef} from 'react'
import {isSaved,backendOutline,pageOutline} from './flow-work.mjs'
import {GraduationCap,ChartNoAxesCombined,CalendarDays,Files,ListChecks,UserRound,Boxes,Minus,Plus,Expand,ChevronsUpDown,MousePointer2,CodeXml,Wallet,LayoutPanelTop,Server,ShieldCheck,Cog,Calculator,Database,Check,TriangleAlert} from 'lucide-react'

const kinds={
 KpiStatCards:['Kết quả học tập',ChartNoAxesCombined,'#5164dc',['averageScore','pendingAssignments','streak']],
 TaskListCard:['Việc cần làm',ListChecks,'#d35421',['subjectTopic','dueDate','statusLabel','isCompleted']],
 MiniCalendarCard:['Lịch học',CalendarDays,'#088477',['day','isSelected','hasEventDot']],
 RecentDocumentsCard:['Tài liệu mới',Files,'#bc3984',['title','format','size','date']]
}
const branchColors=['#5263b6','#a75228','#16796e','#a13e73','#356a96','#6f5a34']
const labels={averageScore:'Điểm trung bình',pendingAssignments:'Bài cần nộp',streak:'Chuỗi ngày học',subjectTopic:'Môn và chủ đề',dueDate:'Hạn nộp bài',statusLabel:'Trạng thái',isCompleted:'Đã hoàn thành?',day:'Ngày trong tháng',isSelected:'Ngày đang chọn',hasEventDot:'Ngày có sự kiện',title:'Tên tài liệu',format:'Định dạng',size:'Dung lượng',date:'Ngày đăng'}
// Let component names wrap between words instead of inside one.
const wordBreaks=text=>String(text).split(/(?<=[a-z0-9])(?=[A-Z])/).flatMap((word,i)=>i?[<wbr key={i}/>,word]:[word])
const withWork=(leaf,hits)=>{
 // A saved edit names its function, so a shared file does not light up every call into it.
 const found=leaf.files?hits.filter(hit=>leaf.files.includes(hit.path)&&(!leaf.fn||!hit.e.action||!hit.e.name||hit.e.name===leaf.fn)):[]
 return found.length?{...leaf,live:found.some(hit=>hit.active),edited:found.some(hit=>isSaved(hit.e)&&(!leaf.fn||leaf.fn===hit.e.name))}:leaf
}
const backendLook={screen:[LayoutPanelTop,'#5263b6'],guard:[ShieldCheck,'#6f5a34'],rule:[Calculator,'#356a96'],service:[Cog,'#16796e'],table:[Database,'#a13e73'],query:[Database,'#a13e73']}
// One API at a time: who calls it on the left, what it does on the right.
export function BackendMap({call,projectId,layoutKey,hits,show,pick,resetView}){
 const {left,right}=backendOutline(call)
 const dress=topic=>({...topic,Icon:backendLook[topic.key][0],color:backendLook[topic.key][1],leaves:topic.leaves.map(leaf=>withWork(leaf,hits))})
 return <MindMap topics={[...left,...right].map(dress)} splitAt={left.length} title={call.backend.name+'()'} rootDetail={call.verb+' '+call.endpoint}
   file={call.backend.handler.file} RootIcon={Server} caption="Đọc từ mã" hits={hits} pick={pick} resetView={resetView} projectId={projectId} layoutKey={layoutKey} wide foldOnTopic startFolded={left.filter(topic=>topic.key==='rule'&&topic.leaves.length>3).map(topic=>topic.id)}
   show={(id,label)=>show(id==='start'?call.source:id,label||call.backend.name+'()')}/>
}
// A branch opens with a few items and adds more on request.
const leafStart=6,leafStep=12
export function PageMindMap({f,before,onSeen,newFiles=[],projectId,layoutKey,title,hits,show,pick,resetView}){
 const props=pageMap(f,title,hits)
 const known=before&&before!==f?new Set(boxKeys(pageMap(before,title,[]).topics).values()):null
 const isNew=item=>[item.file,...item.files||[]].some(file=>newFiles.includes(file))
 const topics=props.topics.map(topic=>({...topic,newFile:isNew(topic),leaves:topic.leaves.map(leaf=>({...leaf,newFile:isNew(leaf)}))}))
 return <MindMap {...props} topics={topics} known={known} onSeen={onSeen} title={title} hits={hits} pick={pick} resetView={resetView}
   show={(id,label)=>show(id==='after-error'?'fail':id,label)} projectId={projectId} layoutKey={layoutKey}/>
}
// Step ids are positions in the code and shift after an edit; the text on the box does not.
export function stepNames(f,title){
 const {topics}=pageMap(f,title,[]),keys=boxKeys(topics),names=new Map()
 for(const topic of topics){
   if(!names.has(topic.id))names.set(topic.id,keys.get(topic.id))
   for(const leaf of topic.leaves)if(!names.has(leaf.id))names.set(leaf.id,keys.get(topic.id+'>'+leaf.id))
 }
 const used=new Map()
 f.sourceGroups?.forEach((group,i)=>group.rows.forEach((row,j)=>{
   const text=[group.component,group.label,row.label].join('>'),count=(used.get(text)||0)+1
   used.set(text,count)
   for(const [end,show] of [['',true],['-http',!!row.http]])
     if(show&&!names.has('source-'+i+'-'+j+end))names.set('source-'+i+'-'+j+end,text+end+'#'+count)
 }))
 return names
}
function pageMap(f,title,hits){
 const outline=f.javafx||f.bridge||(f.parts||[]).length>2?[]:pageOutline(f)
 if(outline.length>1||outline[0]?.leaves.length>1||outline.length&&!f.parts?.length&&!f.api){
   const topics=outline.map((item,i)=>({...item,leaves:item.leaves.map(leaf=>withWork(leaf,hits)),Icon:item.main?MousePointer2:item.other?Boxes:LayoutPanelTop,color:branchColors[i%branchColors.length],
     technical:item.other?undefined:item.component,owner:!item.other&&item.label!==item.component?item.component:undefined,
     sub:item.other?item.other+' thành phần':[item.api&&item.api+' API',item.actions&&item.actions+' thao tác',item.calls&&item.calls+' lời gọi'].filter(Boolean).join(' · ')}))
   const ordered=[...topics.filter((_,i)=>i%2===0),...topics.filter((_,i)=>i%2===1)]
   const half=Math.ceil(topics.length/2)
   const tall=[ordered.slice(0,half),ordered.slice(half)].some(list=>list.reduce((sum,b)=>sum+Math.max(116,Math.min(b.leaves.length,leafStart+1)*46+20),0)>800)
   return {topics:ordered,splitAt:half,file:f.file,RootIcon:GraduationCap,startFolded:tall?topics.filter(b=>!b.main).map(b=>b.id):undefined,wide:true}
 }
 const branches=(f.parts||[]).map((p,i)=>{
   const [label,Icon,color,keys]=kinds[p.component]||[p.label||p.component,Boxes,branchColors[i%branchColors.length],p.fields.map(v=>v.key).slice(0,4)]
   return {id:'part'+i,label,Icon,color,sub:p.label?'':'Dữ liệu mẫu',file:p.target,leaves:keys.filter(k=>p.fields.some(v=>v.key===k)).map(k=>({id:'part'+i+'-'+k,label:p.fields.find(field=>field.key===k)?.label||labels[k]||k}))}
 })
 const profile=f.api&&!f.bridge&&!f.javafx&&{id:'api',label:f.profile?'Hồ sơ cá nhân':'Yêu cầu API',technical:f.fn,Icon:UserRound,color:'#7940df',sub:f.verb+' '+f.endpoint+(f.timeoutMs?' · '+f.timeoutMs/1000+' giây':''),file:f.api.file,leaves:[
   {id:'ok',label:f.profile?'Hiện tên học sinh':/setSuccessMessage/.test(f.ok?.code)?'Hiện thông báo thành công':/navigate\(/.test(f.ok?.code)?'Chuyển trang':'Nhận kết quả',color:'#088477'},
   {id:'fail',label:f.retry?'Lỗi · Thử lại':f.onlyLog?'Lỗi · Ghi nhật ký':/setError\(/.test(f.fail?.code)?'Báo lỗi trên biểu mẫu':'Xử lý lỗi',color:'#ce492c'}
 ]}
 const topic=(id,label,Icon,color,file,items=[],sub='')=>({id,label,Icon,color,file,sub,
   leaves:items.map(edge=>withWork({id:edge.key,label:edge.name+'()',hint:[edge.targetOwner&&edge.targetOwner+'.'+edge.name+'()',edge.context].filter(Boolean).join(' · '),fn:edge.name,files:[edge.target.file]},hits))})
 const java=()=>{
   const local=f.javaCalls.filter(e=>!e.context&&e.call.file===e.target.file)
   const services=f.javaCalls.filter(e=>!e.context&&e.call.file!==e.target.file)
   const outcome=e=>/thành công$/.test(e.context)?'ok':/báo lỗi$/.test(e.context)?'fail':''
   const after=kind=>f.javaCalls.filter(e=>e.context&&outcome(e)===kind)
   const conditional=after(''),ok=after('ok'),fail=after('fail')
   const errors=new Map()
   const collect=(target,issues)=>{
     for(const i of issues||[]){
       const id='java-error/'+target.file+'/'+i.line
       errors.set(id,{id,label:(i.kind==='catch'?'Bắt ':'Ném ')+i.type,hint:target.file+':'+i.line,files:[target.file]})
     }
   }
   collect(f.signature,f.signature.issues)
   const visit=edges=>edges.forEach(e=>{collect(e.target,e.issues);visit(e.children)})
   visit(f.javaCalls)
   return [
     topic('request',f.entry==='initialize'?'Khởi tạo':f.dynamic?'Sự kiện trong Java':'Nút trên giao diện',MousePointer2,'#5263b6',f.request.file,[],f.dynamic?f.fn+'()':f.request.code.replace('="#',' · ').replace(/"$/,'')),
     ...(local.length?[topic('java-local','Xử lý trong controller',CodeXml,'#a75228',f.signature.file,local)]:[]),
     topic('api',f.dynamic?'Lớp xử lý':'Controller',CodeXml,'#7940df',f.signature.file,[],f.controller),
     ...services.map(e=>topic(e.key,e.name+'()',Boxes,'#16796e',e.target.file,e.children,e.targetOwner)),
     ...(f.websocket?.length?[{id:'websocket',label:'WebSocket',Icon:Server,color:'#5263b6',
       sub:f.websocket.length+' vị trí gửi trong mã',leaves:f.websocket.flatMap((link,i)=>[withWork({
         id:'ws-'+i,label:link.packet,hint:[link.method&&link.method+'()',link.unresolved,link.runtime].filter(Boolean).join(' · '),
         files:[link.origin.file,link.send.file,link.handler?.file].filter(Boolean)},hits),
         ...(link.responses||[]).flatMap((reply,j)=>reply.callback?[withWork({id:'ws-'+i+'-reply-'+j,label:reply.packet,
           hint:reply.method+'()',files:[reply.send.file,reply.callback.file]},hits)]:[])
       ])}]:[]),
     ...(conditional.length?[topic('java-callbacks','Điều kiện và gọi lại',ListChecks,'#a13e73',f.signature.file,conditional)]:[]),
     ...(ok.length?[topic('java-ok','Nếu thành công',Check,'#13714a',f.signature.file,ok)]:[]),
     ...(errors.size?[{id:'java-errors',label:'Ngoại lệ trong mã',sub:errors.size+' vị trí bắt hoặc ném lỗi',Icon:TriangleAlert,color:'#b42e48',leaves:[...errors.values()]}]:[]),
     ...(fail.length?[topic('java-fail','Nếu báo lỗi',TriangleAlert,'#b42e48',f.signature.file,fail)]:[])
   ]
 }
 if(profile){
   profile.sub=[profile.sub,f.backend&&'FastAPI · '+f.backend.name+'()'].filter(Boolean).join(' · ')
   if(!branches.length)branches.push(topic('request','Lời gọi từ trang',CodeXml,'#5263b6',f.request.file,[],f.fn+'()'))
 }
 const bridgeCalls=edges=>edges.flatMap(edge=>[edge,...bridgeCalls(edge.children||[])])
 const topics=f.javafx?java():f.bridge?[
   topic('request','Lời gọi JavaScript',MousePointer2,'#5263b6',f.request.file,[],'api.'+f.fn+'()'),
   topic('bridge','Python tiếp nhận',CodeXml,'#16796e',f.signature.file,bridgeCalls(f.pythonCalls||[]),f.fn+'()')
 ]:profile?[...branches.slice(0,Math.ceil(branches.length/2)),profile,...branches.slice(Math.ceil(branches.length/2))]:branches
 if(f.priorError||f.before){
   topics.push({id:'before',label:'Trước khi sửa',Icon:CodeXml,color:'#6f5a34',file:f.file,
     leaves:[{id:f.priorError?'after-error':'output',label:'Sau khi sửa'}]})
 }
 return {topics,startFolded:f.javafx?['java-errors']:undefined,java:!!f.javafx,file:f.file,wide:f.javafx||f.bridge||undefined,rootDetail:f.route&&!topics.length?'Chưa nhận diện được thao tác hoặc API':undefined,RootIcon:f.javafx?Wallet:GraduationCap}
}

// Dragged boxes, kept per project and diagram. The desktop app also writes them to disk.
const layouts=new Map()
function loadLayouts(projectId){
 if(!layouts.has(projectId)){
   const entry={maps:{},ready:false}
   entry.loading=(async()=>{
     try{entry.maps={...await window.pywebview.api.diagram_layout(projectId),...entry.maps}}catch{}
     entry.ready=true
   })()
   layouts.set(projectId,entry)
 }
 return layouts.get(projectId)
}
function useLayout(projectId,layoutKey){
 const store=projectId&&layoutKey?loadLayouts(projectId):null
 const [positions,setPositions]=useState(()=>store?.maps[layoutKey]||{})
 const latest=useRef(positions)
 const touched=useRef(false)
 const move=next=>{touched.current=true;latest.current=next;setPositions(next)}
 React.useEffect(()=>{
   if(!store||store.ready)return
   let active=true
   store.loading.then(()=>{
     if(!active||touched.current)return
     latest.current=store.maps[layoutKey]||{}
     setPositions(latest.current)
   })
   return ()=>{active=false}
 },[store,layoutKey])
 function save(){
   if(!store)return
   store.maps[layoutKey]=latest.current
   window.pywebview?.api?.diagram_layout?.(projectId,layoutKey,latest.current).catch(()=>{})
 }
 return {positions,latest,move,save}
}
// Name boxes by what they show: numbered ids shift whenever the code changes.
function boxKeys(topics){
 const keys=new Map(),used=new Map()
 const add=(id,text)=>{
   const count=(used.get(text)||0)+1
   used.set(text,count)
   keys.set(id,count>1?text+'#'+count:text)
   return keys.get(id)
 }
 for(const topic of topics){
   const parent=add(topic.id,'/'+topic.label)
   for(const leaf of topic.leaves)add(topic.id+'>'+leaf.id,parent+'>'+(leaf.more?'+':leaf.label))
 }
 return keys
}

export function MindMap({projectId,layoutKey,topics,title,file,RootIcon=CodeXml,hits=[],show,pick,resetView,caption='Phân tích mã',splitAt,rootDetail,startFolded,onFold,foldOnTopic=false,dense=false,wide=false,java=false,review=false,known=null,onSeen}){
 const pitch=review?60:dense?37:wide?54:46,leafHalf=review?97:java?162:wide?118:83
 const [fold,setFold]=useState(()=>new Set(startFolded?.filter(id=>topics.some(t=>t.id===id))))
 const toggle=next=>{setFold(next);onFold?.([...next])}
 const [extra,setExtra]=useState({})
 const {positions,latest,move,save}=useLayout(projectId,layoutKey)
 const art=useRef(null)
 const gesture=useRef(null)
 const [extent,setExtent]=useState(null)
 React.useLayoutEffect(()=>{
   const surface=art.current.parentElement,viewport=surface.parentElement
   if(!viewport.closest('.change-map'))return
   const observer=new ResizeObserver(()=>{
     const scale=surface.getBoundingClientRect().width/art.current.offsetWidth
     setExtent({percent:Math.round(100*scale),overflow:surface.offsetWidth>viewport.offsetWidth+2})
   })
   observer.observe(surface)
   observer.observe(viewport)
   return ()=>observer.disconnect()
 },[])
 function revealEdge(side){
   const surface=art.current.parentElement,viewport=surface.parentElement
   const map=surface.getBoundingClientRect(),frame=viewport.getBoundingClientRect()
   viewport.dispatchEvent(new CustomEvent('diagramzoom',{bubbles:true,detail:{
     x:side<0?frame.left-map.left+10:frame.right-map.right-10,y:0
   }}))
 }
 const suppressClick=useRef(false)
 const split=splitAt??Math.floor(topics.length/2)
 const trimmed=wide?topics.map(b=>{
   const limit=leafStart+(extra[b.id]||0),left=b.leaves.length-limit
   return left>1?{...b,leaves:[...b.leaves.slice(0,limit),{id:b.id+'-more',more:b.id,label:'Xem thêm '+(left>leafStep?leafStep+' / '+left:left)+' mục'}]}:b
 }):topics
 const keys=boxKeys(trimmed)
 const boxKey=id=>keys.get(id)||id
 const all=known&&boxKeys(topics)
 const current=all&&new Set(all.values())
 const added=all?[...current].filter(key=>!known.has(key)).length:0
 const gone=all?[...known].filter(key=>!current.has(key)).map(key=>key.split('>').at(-1).replace(/^\//,'')):[]
 const isAdded=id=>!!known&&!known.has(boxKey(id))
 const mine=(item,id)=>item.newFile?<i className="mm-new-mark">Tệp mới</i>:isAdded(id)?<i className="mm-new-mark">Mới</i>:null
 const sides=[trimmed.slice(0,split),trimmed.slice(split)]
 const mark=file=>{
   const files=Array.isArray(file)?file:[file]
   return hits.find(v=>files.includes(v.path)&&v.active)||hits.find(v=>files.includes(v.path))
 }
 // Room for the text a branch really holds, so long names do not push boxes into each other.
 const room=b=>{const lines=(text,width)=>text?Math.ceil(String(text).length/width):0
   return Math.max(dense?84:100,30+lines(b.label,13)*20+(lines(b.owner,14)+lines(b.sub,16))*17+(mark(b.files||b.file)?20:0))}
 // Many branches stand in two staggered columns on each side to stay on one screen.
 const twin=dense&&topics.length>12
 const rows=sides.map(list=>list.map(b=>({...b,height:fold.has(b.id)?twin?room(b)*.54:room(b):Math.max(room(b)+(dense?0:16),b.leaves.length*pitch+20)})))
 const reduced=review&&topics.every(t=>fold.has(t.id))
 const H=Math.max(reduced?220:review?384:524,...rows.map(list=>list.reduce((a,b)=>a+b.height,0)+26))
 const W=reduced?700:review?1120:java?1710:twin?1560:wide?1260:1130
 const wires=[],buttons=[]
 const tag=file=>{const w=mark(file);return w&&<em className={w.active?'running work-badge':''} title={w.e.agent+' · '+w.verb}>{w.verb}</em>}
 const curve=(x,y,x2,y2)=>'M'+x+' '+y+' C'+(x+(x2-x)*.54)+' '+y+' '+(x2-(x2-x)*.48)+' '+y2+' '+x2+' '+y2
 function position(id,x,y,halfWidth=83){
   // A dragged box goes anywhere; only the default layout keeps to the frame.
   const offset=positions[boxKey(id)]
   if(offset)return {x:x+offset.x,y:y+offset.y}
   return {x:Math.max(halfWidth+4,Math.min(W-halfWidth-4,x)),
     y:Math.max(42,Math.min(H-42,y))}
 }
 const leafAt=(id,x,y)=>({x:x+(positions[boxKey(id)]?.x||0),y:y+(positions[boxKey(id)]?.y||0)})
 const flip=id=>{const next=new Set(fold);if(!next.delete(id)){next.add(id);setExtra(({[id]:_,...rest})=>rest)}toggle(next)}
 // The same code can appear in several branches, so each button has its own node key.
 function dragNode(id,label,act=show,node=id){
   return {
     onPointerDown(event){
       if(event.button!==0)return
       suppressClick.current=false
       const rect=art.current.getBoundingClientRect()
       gesture.current={id:node,pointer:event.pointerId,startX:event.clientX,startY:event.clientY,
         ratio:rect.width/W,offset:positions[boxKey(node)]||{x:0,y:0},moved:false}
       event.currentTarget.setPointerCapture(event.pointerId)
     },
     onPointerMove(event){
       const g=gesture.current
       if(!g||g.id!==node||g.pointer!==event.pointerId)return
       const dx=event.clientX-g.startX,dy=event.clientY-g.startY
       if(!g.moved&&Math.hypot(dx,dy)<5)return
       g.moved=true
       move({...latest.current,[boxKey(node)]:{x:g.offset.x+dx/g.ratio,y:g.offset.y+dy/g.ratio}})
     },
     onLostPointerCapture(){
       suppressClick.current=!!gesture.current?.moved
       if(suppressClick.current)save()
       gesture.current=null
     },
     onClick(event){
       if(event.detail&&suppressClick.current){suppressClick.current=false;return}
       act(id,label)
     }
   }
 }
 const root=position('start',W/2,H/2,97)
 const groupNames=topics.map(b=>b.id)
 rows.forEach((list,side)=>{
   const dir=side?1:-1,mid=W/2
   let y=13
   const gap=list.length?(H-26-list.reduce((a,b)=>a+b.height,0))/list.length:0
   list.forEach((b,order)=>{
     const cy=y+(b.height+gap)/2,x=mid+dir*(java?320:twin&&order%2?440:230),leafX=mid+dir*(review?452:java?674:twin?690:wide?495:467)
     y+=b.height+gap
     const closed=fold.has(b.id),Icon=b.Icon
     const topic=position(b.id,x,cy,java?148:91)
     // Items travel with their branch and stay on the side facing away from the centre.
     const out=positions[boxKey(b.id)]||positions.start?(topic.x<root.x?-1:1):dir
     const style={left:topic.x,top:topic.y,'--ink-map':b.color}
     const activeBranch=mark(b.files||b.file)?.active||b.leaves.some(l=>l.live)
     wires.push(<path key={b.id} d={curve(root.x+out*60,root.y,topic.x-out*72,topic.y)} stroke={b.color} strokeWidth={3} className={activeBranch?'ai-wire':undefined}/>)
     buttons.push(<div key={b.id} style={style} className={isAdded(b.id)?'mm-group mm-new':'mm-group'}>{mine(b,b.id)}
       <button className={mark(b.files||b.file)?.active?"mm-topic ai-touch":"mm-topic"} title={b.technical?[b.technical,b.sub].join(' · '):undefined} aria-pressed={pick===b.id} {...dragNode(b.id,b.label,foldOnTopic?flip:show)}><Icon size={21}/><span><strong>{wordBreaks(b.label)}</strong>{b.owner&&<small className="mm-owner">{wordBreaks(b.owner)}</small>}<small>{b.sub}</small>{tag(b.files||b.file)}</span></button>
       {!!b.leaves.length&&<button className="mm-toggle" style={{[out>0?'right':'left']:-11}} aria-label={(closed?'Mở ':'Thu ')+b.label} aria-expanded={!closed} onClick={()=>flip(b.id)}>{closed?<Plus size={14}/>:<Minus size={14}/>}</button>}
     </div>)
     if(closed)return
     b.leaves.forEach((l,j)=>{
       const ly=cy+(j-(b.leaves.length-1)/2)*pitch,color=l.color||b.color
       const node=b.id+'>'+l.id
       const leaf=leafAt(node,topic.x+out*Math.abs(leafX-x),topic.y+ly-cy)
       wires.push(<path key={node} d={curve(topic.x+(leaf.x<topic.x?-1:1)*(java?146:88),topic.y,leaf.x+(leaf.x<topic.x?leafHalf:-leafHalf),leaf.y)} stroke={color} strokeWidth={1.6} className={l.live?'ai-wire':undefined} strokeDasharray={l.muted?'4 5':undefined}/>)
       buttons.push(<button key={node} className={l.more?"mm-leaf mm-more":['mm-leaf',l.live&&'ai-touch',l.deep&&'mm-deep',l.table&&'mm-table',l.write&&'mm-write',l.prose&&'mm-prose',!l.more&&isAdded(node)&&'mm-new'].filter(Boolean).join(' ')} title={l.hint} style={{left:leaf.x,top:leaf.y,'--ink-map':color}} {...dragNode(l.id,l.label,l.more?()=>setExtra(now=>({...now,[l.more]:(now[l.more]||0)+leafStep})):show,node)} aria-pressed={l.more?undefined:pick===l.id}>{!l.more&&mine(l,node)}{wide?l.label:wordBreaks(l.label)}{l.edited&&<i className="edited-dot" aria-label="AI vừa sửa"/>}{l.detail&&<small>{l.detail}</small>}</button>)
     })
   })
 })
 return <div className={'mm-wrap'+(java?' java-map':'')+(dense?' dense-map':'')+(wide?' wide-map':'')}>
   <div className="mm-controls">
   {extent&&<div className="map-extent">
    {extent.overflow&&<button aria-label="Xem nhánh trái" onClick={()=>revealEdge(-1)}>←</button>}
    <button title="Tỷ lệ hiển thị thực · căn lại vị trí" onClick={resetView}>Thực {extent.percent}%</button>
    {extent.overflow&&<button aria-label="Xem nhánh phải" onClick={()=>revealEdge(1)}>→</button>}
   </div>}
   <span>{caption} · {groupNames.length} nhánh</span>{(added>0||gone.length>0)&&<p className="mm-diff" role="status">{added>0&&<b>{added} ô mới</b>}{gone.length>0&&<em title={gone.join(', ')}>Đã bỏ: {gone.slice(0,2).join(', ')}{gone.length>2&&' và '+(gone.length-2)+' ô nữa'}</em>}<button type="button" onClick={onSeen}>Đã xem</button></p>}<details className="mm-layout-menu" name="business-diagram-menu"><summary>Bố cục</summary><div><button onClick={()=>toggle(fold.size?new Set():new Set(groupNames))}><ChevronsUpDown size={15}/>{fold.size?'Mở tất cả':'Thu gọn'}</button><button onClick={()=>{move({});save();resetView()}} aria-label="Đặt lại bố cục" title="Đặt lại bố cục"><Expand size={15}/>Đặt lại bố cục</button></div></details></div>
   <div className="mm-viewport" aria-label="Cuộn bánh xe để thu phóng, kéo nền để di chuyển">
    <div className="mm-surface" style={{'--map-width':W+'px','--map-height':H+'px'}}>
    <div ref={art} className="mm-art" style={{width:W,height:H}}>
     <svg width={W} height={H} fill="none" strokeLinecap="round" aria-hidden="true">{wires}</svg>
     {buttons}
     <button className={mark(file)?.active?"mm-root ai-touch":"mm-root"} style={{top:root.y,left:root.x}} aria-pressed={pick==='start'} {...dragNode('start')}><RootIcon size={32}/><strong className={java&&title.length>35?'long-name':undefined}>{title}</strong>{rootDetail&&<small>{rootDetail}</small>}{tag(file)}</button>
    </div></div>
   </div>
 </div>
}

export function useDiagramPan(viewKey){
 const canvas=React.useRef(null)
 const pan=React.useRef({x:0,y:0,drag:null})
 const [panned,setPanned]=useState(false)
 function moveView(x,y){
   pan.current.x=x
   pan.current.y=y
   canvas.current.style.setProperty('--diagram-pan-x',x+'px')
   canvas.current.style.setProperty('--diagram-pan-y',y+'px')
 }
 function resetView(){
   moveView(0,0)
   setPanned(false)
 }
 React.useLayoutEffect(resetView,[viewKey])
 function startPan(event){
   const {target,currentTarget,pointerId,clientX,clientY}=event
   if(event.button!==0||!event.isPrimary||!target.closest('.mm-viewport,.seq-scroll')||
      target.closest('button,a,input,select,textarea,summary,.seq-arrow,[contenteditable]'))return
   event.preventDefault()
   const {x,y}=pan.current
   pan.current.drag={pointerId,startX:clientX,startY:clientY,x,y}
   currentTarget.setPointerCapture(pointerId)
   currentTarget.dataset.panning=''
 }
 function panView(event){
   const drag=pan.current.drag
   if(drag?.pointerId!==event.pointerId)return
   moveView(drag.x+event.clientX-drag.startX,drag.y+event.clientY-drag.startY)
 }
 function endPan(event){
   const drag=pan.current.drag
   if(!drag||(event.type!=='blur'&&drag.pointerId!==event.pointerId))return
   pan.current.drag=null
   delete canvas.current.dataset.panning
   setPanned(Boolean(pan.current.x||pan.current.y))
 }
 React.useLayoutEffect(()=>{
   const host=canvas.current
   const onZoom=({detail})=>{
     if(detail.reset){resetView();return}
     moveView(pan.current.x+detail.x,pan.current.y+detail.y)
     setPanned(Boolean(pan.current.x||pan.current.y))
   }
   host.addEventListener('diagramzoom',onZoom)
   return ()=>host.removeEventListener('diagramzoom',onZoom)
 },[])
 React.useEffect(()=>{
   window.addEventListener('pointermove',panView)
   window.addEventListener('pointerup',endPan)
   window.addEventListener('pointercancel',endPan)
   window.addEventListener('blur',endPan)
   return ()=>{
     window.removeEventListener('pointermove',panView)
     window.removeEventListener('pointerup',endPan)
     window.removeEventListener('pointercancel',endPan)
     window.removeEventListener('blur',endPan)
   }
 },[])
 return {canvas,pan,panned,startPan,moveView,resetView,markPanned:()=>setPanned(true)}
}
