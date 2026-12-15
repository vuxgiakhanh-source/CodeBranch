import React,{useEffect,useState} from 'react'
import {inspectTrace,explainActivity,taskItems,matchingCalls} from './activity.mjs'

function Requirement({task}){
 const [result,set]=useState('')
 useEffect(()=>{
   let active=true
   set('')
   if(task&&window.codeBranchDesktop)window.pywebview.api.chat_history(null).then(data=>{
     if(active)set(data.messages?.find(m=>m.turn===task&&m.role==='user')?.text||'Chưa tìm thấy yêu cầu khớp mã lượt trong 12 lượt Codex gần nhất.')
   }).catch(()=>{if(active)set('Không đọc được yêu cầu.')})
   return ()=>{active=false}
 },[task])
 return <div className="evidence"><b>Yêu cầu</b><p>{task?result||'Đang đối chiếu mã lượt…':'Chưa có mã tác vụ để đối chiếu yêu cầu.'}</p></div>
}

function Architecture({focus,items,go,info}){
 const [scale,set]=useState(1)
 const [staticView,change]=useState(false)
 const observed=focus.runtime&&!staticView
 const incoming=observed?info.before:info.related.filter(r=>r.incoming)
 const outgoing=observed?info.after:info.related.filter(r=>!r.incoming)
 function node(c,key,center=false){
   const path=info.path(c)||'Chưa xác định tệp'
   return <button className={'component '+(center?'primary-node':'')} key={key} onClick={()=>go(3,c)} title={path}>
     {center&&focus.action&&<small>{focus.action} · {focus.agent}</small>}
     <small>{path.split('/').slice(-3,-1).join('/')}</small>
     <b>{path.split('/').at(-1)}</b>
     {scale>0&&<code>{c.owner?c.owner+'.':''}{c.fn||c.name||c.label}{c.fn||c.name?'()':''}</code>}
     {scale>1&&<small>{c.order?'#'+c.order+' · ':''}{c.line?'Dòng '+c.line:''} {c.elapsed!=null?c.elapsed+' ms':''}</small>}
   </button>
 }
 function group(entries){
   const list=scale?entries:[...new Map(entries.map(e=>[info.path(e),e])).values()]
   return <div className="neighbors">{list.map((e,i)=>node(e,i))}</div>
 }
 return <>
   <div className="trace-tools">{focus.runtime&&<button onClick={()=>change(!staticView)}>{staticView?'Xem lần chạy':'Xem phụ thuộc hiện tại'}</button>}
     <select aria-label="Mức chi tiết" value={scale} onChange={e=>set(Number(e.target.value))}>{['Tệp','Hàm','Lời gọi và dòng'].map((s,i)=><option key={i} value={i}>{s}</option>)}</select></div>
   <h2>{observed?'Quan hệ trong lần chạy':'Quan hệ gọi trực tiếp trong mã hiện tại'}</h2>
   <p>{observed?'Chỉ hiển thị các lời gọi có quan hệ cha và con trong bản ghi.':'Phân tích tĩnh có thể bỏ sót lời gọi động. Phụ thuộc chưa chứng minh có ảnh hưởng khi chạy.'}</p>
   <div className="architecture">
     {incoming.length>0&&<>{group(incoming)}<div className="relation">↓ gọi</div></>}
     {node(focus,'main',true)}
     {outgoing.length>0&&<><div className="relation">↓ gọi trực tiếp · {outgoing.length}</div>{group(outgoing)}</>}
   </div>
   {!incoming.length&&!outgoing.length&&<p>Chưa có quan hệ gọi xác định cho vị trí này.</p>}
   {!focus.runtime&&<FileList {...{items,go,info}}/>}
 </>
}

function FileList({items,go,info}){
 const events=items.filter(e=>e.file).sort((a,b)=>Number(!!b.diff)-Number(!!a.diff))
 return <><h3>Tệp được nhắc đến trong nhật ký</h3>{[...new Map(events.map(e=>[info.path(e),true])).keys()].map(path=>{
   const e=events.find(a=>info.path(a)===path)
   return <button className="event-line" key={path} onClick={()=>go(3,e)}>{path} · {e.diff?'Có diff':'Xem bằng chứng'} ↗</button>
 })}</>
}

function Source({focus,items,info,index,go,projectId}){
 const [linked,setLinked]=useState(null)
 useEffect(()=>{
   let current=true
   setLinked(null)
   if(focus.runtime&&focus.aiRun)window.readLinkedRun(projectId,focus.aiRun).then(data=>{
     if(current&&data.project===projectId)setLinked({...data,id:focus.aiRun})
   }).catch(()=>{if(current)setLinked({id:focus.aiRun,unavailable:true})})
   return ()=>{current=false}
 },[projectId,focus.aiRun])
 const record=focus.aiRun&&linked?.id===focus.aiRun?linked:null
 const matches=record?.changes?matchingCalls(focus,record.changes,info.prefix):[]
 const origin=focus.runtime?matches.length===1?matches[0]:null:focus
 const tests=focus.runtime?taskItems(record?.events||[],origin).filter(e=>e.test):info.tests
 const [lines,set]=useState(null)
 const r=index.rows[info.row]
 useEffect(()=>{
   let active=true
   set(null)
   if(r&&window.codeBranchDesktop)window.pywebview.api.source_lines(index.version,info.row).then(v=>{if(active)set(v)}).catch(()=>{})
   return ()=>{active=false}
 },[index.version,info.row])
 const edits=focus.runtime?matches.filter(e=>e.diff):focus.diff?[focus]:info.edits.filter(e=>e.diff)
 return <>
  <div className="trace-tools"><button onClick={()=>go(2,focus)}>← Kiến trúc</button></div>
  <h2>{info.file||'Chưa xác định tệp'}</h2>
  <code>{focus.owner?focus.owner+'.':''}{focus.fn||focus.name||focus.label}{r?' · dòng '+r[2]:''}</code>
  {focus.runtime&&<p>{!focus.aiRun?'Lượt chạy độc lập · Chưa có liên kết với tác vụ AI.':
    !record?'Đang đối chiếu tác vụ AI…':record.unavailable?'Không đọc được tác vụ AI liên kết.':
    matches.length?'Khớp tên hàm và phiên bản tệp với '+matches.length+' thay đổi trong tác vụ #'+focus.aiRun.slice(-6):
    'Đã liên kết tác vụ nhưng chưa xác định được thay đổi khớp phiên bản hàm.'}</p>}
  {edits.map((e,i)=><section key={i}><h3>Thay đổi đã ghi · {e.name}</h3><pre>{e.diff.split('\n').map((s,k)=><div key={k} className={s.startsWith('+')?'added':s.startsWith('-')?'removed':''}>{s||' '}</div>)}</pre>{e.truncated&&<p>Bản ghi đã cắt bớt diff.</p>}</section>)}
  {!edits.length&&<p>Không có diff liên kết trực tiếp với lựa chọn này.</p>}
  {lines?<><h3>Mã hiện tại · có thể khác phiên bản khi chạy</h3><pre>{lines.map((s,k)=><div key={k}><span>{r[2]+k}</span>{s}</div>)}</pre></>:<p>Chỉ hiển thị mã khi khớp hàm Python trong chỉ mục hiện tại.</p>}
  {!r&&info.file&&index.rows.map((a,k)=>info.prefix+a[0]===info.file&&<button key={k} className="event-line" onClick={()=>go(3,{file:info.file,fn:a[1],line:a[2],owner:a[4],staticOnly:true})}>{a[1]}() · dòng {a[2]}</button>)}
  {origin&&!origin.staticOnly&&<Requirement task={origin.task}/>}
  <h3>Kiểm thử cùng tác vụ và agent</h3>
  {tests.length?tests.map((e,i)=><p key={i}>{e.test} · {e.exit==null?'Chưa có mã thoát':'Mã thoát '+e.exit}</p>):<p>Chưa có kết quả kiểm thử liên kết.</p>}
  {tests.length>0&&<p>Chưa xác định kiểm thử nào bao phủ hàm này.</p>}
 </>
}

export function Engineering({items,layer,focus,go,index,prefix,projectId}){
 const event=focus||items.find(e=>e.action)||items[0]
 if(!event)return <div className="engineering">Chưa có hoạt động.</div>
 if(event.staticOnly)items=[]
 else if(!event.runtime)items=taskItems(items,event)
 const info=inspectTrace(items,event,index,prefix)
 const props={items,focus:event,go,index,info,projectId}
 return <div className="engineering">{layer===2?<Architecture {...props}/>:layer===3?<Source {...props}/>:<>
   <h2>{event.agent||'Hoạt động AI'} · {event.task?'Tác vụ '+event.task.slice(-8):'Chưa có mã tác vụ'}</h2>
   <Requirement task={event.task}/>
   <p>Chưa có bản ghi xác nhận đường đi nghiệp vụ. Các mốc dưới đây thuộc tác vụ đang xem.</p>
   <div className="task-evidence">
     {[[1,'Thao tác',items.filter(e=>!e.lifecycle&&!e.action&&!e.test)],
       [3,'Thay đổi',items.filter(e=>e.action)],
       [1,'Kiểm thử',items.filter(e=>e.test)]].map(([next,name,entries])=>{
         const target=entries.includes(event)?event:entries[0]
         return <button key={name} disabled={!target} aria-pressed={!!target&&target===event}
           onClick={()=>go(next,target)}><b>{name} · {entries.length}</b><span>{target?explainActivity(target).heading:'Chưa ghi nhận'}</span></button>
       })}
   </div>
   {event.file&&<button className="event-line selected-event" onClick={()=>go(3,event)}>Đang xem · {info.file} {event.name?' · '+event.name+'()':''} ↗</button>}
   <FileList {...props}/>
   <h3>Hoạt động theo thời gian</h3>
   {[...items].reverse().map((e,i)=>{const a=explainActivity(e);return <button key={i} className={'event-line '+a.tone+(e===event?' selected-event':'')} onClick={()=>go(e.file?3:1,e)}>{a.time} · {a.actor} · {a.heading} · {a.status}</button>})}
 </>}</div>
}
