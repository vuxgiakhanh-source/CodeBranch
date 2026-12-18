import React from 'react'

export function PythonCallTree({calls,selected,onSelect}){
 return <ul className="python-call-tree">{calls.map(edge=><li key={edge.key}>
   <button type="button" aria-pressed={selected===edge.key} onClick={()=>onSelect(edge)}>
     <strong>{edge.name}()</strong><small>{edge.target.file} · {edge.target.line}</small>
   </button>
   {edge.children.length>0&&<PythonCallTree calls={edge.children} selected={selected} onSelect={onSelect}/>}
 </li>)}</ul>
}

export function PythonCallPreview({flow}){
 const [selected,select]=React.useState(null)
 return <section className="python-call-preview">
   <strong>{flow.fn}()</strong>
   <p>Lời gọi Python trực tiếp tìm được trong mã. Chưa ghi nhận lượt chạy.</p>
   <PythonCallTree calls={flow.pythonCalls} selected={selected?.key} onSelect={select}/>
   {selected&&[selected.call,selected.target].map((ref,i)=><div key={i}>
     <small>{ref.file} · dòng {ref.line}</small><pre tabIndex={0}>{ref.code}</pre>
   </div>)}
 </section>
}

const meanings={
 business_flows:'Phân tích luồng nghiệp vụ',attach_fastapi_routes:'Ghép tuyến FastAPI',
 attach_webview_flows:'Nối giao diện với Python',read_fastapi_modules:'Đọc các mô-đun FastAPI',
 registered_routers:'Tìm router đã đăng ký',python_call_graph:'Tìm lời gọi hàm Python',
 source_ref:'Xác định vị trí mã',literal_prefix:'Đọc tiền tố đường dẫn',
 chat_prompt_changes:'Tìm thay đổi theo yêu cầu',chat_history:'Đọc lịch sử Chat'
}
function Branches({calls,pick,show,root=false,depth=0,javafx=false}){
 const groups=new Map()
 for(const edge of calls){
   const id=JSON.stringify([edge.target.file,edge.target.line,edge.name])
   if(!groups.has(id))groups.set(id,[])
   groups.get(id).push(edge)
 }
 return <div className={root?'py-fork':'py-twigs'}>{[...groups.values()].map(group=>{
   const edge=group[0],multi=group.length>1
   const active=group.some(e=>pick===e.key||pick?.startsWith(e.key+'/'))
   function branch(e){
     return <React.Fragment key={e.key}>
       <button className="py-hop" data-role={javafx?(e.context?'conditional':e.target.file!==e.call.file?'service':'local'):undefined} aria-pressed={pick===e.key} onClick={()=>show(e.key,e.name+'()')}>
         {multi?<strong>Gọi tại dòng {e.call.line}</strong>:<>
           {meanings[e.name]&&<strong>{meanings[e.name]}</strong>}
           <code>{e.name}()</code></>}
         <small title={e.target.file}>{javafx?e.target.file.split('/').at(-1):e.target.file} · {e.target.line}{e.context&&' · '+e.context}</small>
       </button>
       {!!e.children.length&&(depth===0&&!javafx
         ?<Branches calls={e.children} pick={pick} show={show} depth={depth+1} javafx={javafx}/>
         :<details className="py-more" open={pick?.startsWith(e.key+'/')||undefined}>
           <summary>{e.children.length} vị trí gọi hàm</summary>
           <Branches calls={e.children} pick={pick} show={show} depth={depth+1} javafx={javafx}/>
         </details>)}
     </React.Fragment>
   }
   return <div key={edge.key} className="py-arm">{multi?
     <details open={active||undefined}><summary>{edge.name}() · {group.length} vị trí</summary>{group.map(branch)}</details>
     :branch(edge)}</div>
 })}</div>
}
export function PythonOverview({flow:f,pick,show}){
 return <section className="python-call-overview">
   <header><h3>{meanings[f.fn]||f.fn+'()'}</h3><span>Mã hiện tại · Chưa có bản ghi chạy cho sơ đồ</span></header>
   <div className="py-entry">
     <button className="py-hop" aria-pressed={pick==='request'} onClick={()=>show('request','Lời gọi JavaScript')}>
       <strong>Giao diện gọi hàm</strong><code>api.{f.fn}()</code><small>{f.request.file} · {f.request.line}</small>
     </button>
     <span>pywebview</span>
     <button className="py-hop" aria-pressed={pick==='bridge'} onClick={()=>show('bridge',f.fn+'()')}>
       <strong>Python tiếp nhận</strong><code>{f.fn}()</code><small>{f.signature.file} · {f.signature.line}</small>
     </button>
   </div>
   {!!f.pythonCalls?.length&&<Branches root calls={f.pythonCalls} pick={pick} show={show}/>}
 </section>
}
