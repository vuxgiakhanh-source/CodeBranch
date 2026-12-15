import React,{useId} from 'react'
import {Monitor,Layers,Cloud,GitBranch} from 'lucide-react'

export function SequenceMap({flow,hits,show,pick}){
 const markerId=useId()
 const fileName=path=>path.split('/').at(-1)
 const lanes=[
   ['Giao diện',fileName(flow.file),Monitor,flow.file],
   ['Dịch vụ',fileName(flow.api.file),Layers,flow.api.file],
   ['API',flow.endpoint,Cloud]
 ]
 const groups=[
   {kind:'request',rows:[
     {from:0,to:1,label:'1. '+flow.fn,key:'request'},
     {from:1,to:2,label:'2. '+flow.verb+' '+flow.endpoint,key:'http',
      note:flow.timeoutMs?'Tối đa '+flow.timeoutMs/1000+' giây':null}
   ]},
   {kind:'success',title:'Nếu yêu cầu thành công',rows:[
     {from:2,to:1,label:'3. Phản hồi API',key:'http',reply:true},
     {from:1,to:0,label:'4. Trả dữ liệu về giao diện',key:'return',reply:true},
     {from:0,to:0,label:flow.profile?'5. Hiện tên học sinh':'5. Xử lý kết quả',key:'ok'}
   ]},
   {kind:'failure',title:'Nếu lời gọi ném lỗi',rows:[
     {from:1,to:0,label:'3. Chuyển vào catch',key:'fail',reply:true},
     {from:0,to:0,label:flow.retry?'4. Hiện nút “Thử lại”':flow.onlyLog?'4. Ghi lỗi vào console':'4. Xử lý ngoại lệ',key:'fail'},
     ...(flow.retry?[{from:0,to:0,label:'5. Bấm “Thử lại” → gọi lại từ bước 1',key:'retry'}]:[])
   ]}
 ]
 const x=lane=>(lane+.5)*100
 return <div className="seq-scroll">
  <section className="seq-map" aria-label="Sơ đồ tuần tự">
   <div className="seq-caption">Suy ra từ mã nguồn</div>
   <div className="seq-lanes">
    {lanes.map(([name,file,Icon,path])=>{
     const active=path&&hits.find(hit=>hit.path===path&&hit.active)
     return <div key={name} className={active?'ai-touch':undefined}><strong><Icon size={15} aria-hidden="true"/>{name}</strong><code>{file}</code>
     {active&&<span className="work-badge running">{active.e.agent} · {active.verb}</span>}</div>
    })}
   </div>
   <div className="seq-body">
    <div className="seq-lifelines" aria-hidden="true"><i/><i/><i/></div>
    {groups.map(({kind,title,rows})=><section className={'seq-group '+kind} key={kind} aria-label={title||'Gửi yêu cầu'}>
     {title&&<h3><GitBranch size={13} aria-hidden="true"/>{title}</h3>}
     {rows.map(({from,to,label,key,reply,note},index)=>{
       const same=from===to
       const left=same?x(from)+3:Math.min(x(from),x(to))+3
       return <div className={'seq-row'+(note?' with-note':'')} key={label}>
        <button aria-pressed={pick===key} style={{left:left/3+'%',width:(same?140:94)/3+'%'}} onClick={()=>show(key,label.replace(/^\d+\. /,''))}>
          {label}{note&&<small>{note}</small>}
        </button>
        <svg viewBox="0 0 300 36" preserveAspectRatio="none" aria-hidden="true">
         <defs><marker id={markerId+'-'+kind+index} markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto" markerUnits="userSpaceOnUse">
          <path d="M0 0L7 3.5L0 7Z" fill="currentColor"/>
         </marker></defs>
         <path d={same?'M'+x(from)+' 9 h12 v19 h-11':'M'+x(from)+' 20 H'+x(to)}
          fill="none" stroke="currentColor" strokeDasharray={reply?'4 2':undefined}
          vectorEffect="non-scaling-stroke" markerEnd={'url(#'+markerId+'-'+kind+index+')'}/>
        </svg>
       </div>
     })}
    </section>)}
   </div>
  </section>
 </div>
}
