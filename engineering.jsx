import {cleanMessage,messageHtml,latestExchange,proposedFlow} from './chat-view.mjs'
import {FileCode2,Braces,MessageSquare,FilePenLine,Search,Terminal,FlaskConical,AlertCircle,ArrowUpRight,Bot,Workflow,Paintbrush} from 'lucide-react'
window.messageHtml=messageHtml
import hljs from 'highlight.js/lib/core'
import javascript from 'highlight.js/lib/languages/javascript'
import typescript from 'highlight.js/lib/languages/typescript'
import python from 'highlight.js/lib/languages/python'
import 'highlight.js/styles/github.css'
import React,{useEffect,useState} from 'react'
import {inspectTrace,explainActivity,taskItems,matchingCalls} from './activity.mjs'

hljs.registerLanguage('python',python)
hljs.registerLanguage('javascript',javascript)
hljs.registerLanguage('typescript',typescript)
hljs.registerLanguage('plain',()=>({contains:[]}))
function sourceLanguage(path){
 const ext=path?.split('.').at(-1)?.toLowerCase()
 if(['ts','tsx','mts','cts'].includes(ext))return 'typescript'
 if(['js','mjs','jsx','cjs'].includes(ext))return 'javascript'
 return ext==='py'?'python':'plain'
}
function Requirement({task,live=false,children}){
 const [result,set]=useState(null)
 useEffect(()=>{
   let active=true,timer
   set(null)
   async function read(cursor=null,until=Date.now()+15000){
     let next=null
     try{
       const data=await window.pywebview.api.chat_history(null,cursor)
       if(!active)return
       next=data.cursor
       if(!data.unchanged){
         set({task,steps:proposedFlow(data.messages||[],task),...latestExchange(data.messages||[],task)})
       }
     }catch{if(active)set({task})}
     if(active&&live)timer=setTimeout(()=>Date.now()>until?read():read(next,until),next?60:2000)
   }
   if(task&&window.codeBranchDesktop)read()
   return ()=>{active=false;clearTimeout(timer)}
 },[task,live])
 const current=result?.task===task?result:null
 const request=current?.request||(!task?'Chưa có mã tác vụ.':current?'Chưa tìm thấy yêu cầu khớp lượt này.':'Đang đối chiếu cuộc trò chuyện…')
 return <div className="task-path">
   <div className="work-intent"><Workflow size={18}/><strong>{cleanMessage(request).text.split('\n').find(t=>t.trim())?.slice(0,125)}</strong></div>
   {current?.steps?.length>0&&<div className="intent-flow"><strong>Luồng dự kiến · Chưa xác minh</strong><ol>{current.steps.map((step,i)=><li key={i}>{step}</li>)}</ol></div>}
   {children}
 </div>
}

function WorkBranches({items,go,focus}){
 const reads=items.filter(e=>e.file&&!e.ambiguous&&!e.outside&&['Đọc tệp','Xem mã nguồn'].includes(e.label))
 const edits=items.filter(e=>e.action&&!e.ambiguous&&!e.outside)
 const tests=items.filter(e=>e.test)
 const errors=items.filter(e=>e.failed||Number.isInteger(e.exit)&&e.exit!==0)
 const passed=tests.filter(e=>e.exit===0&&!e.failed)
 const groups=[
   ...(reads.length?[['Đã xem mã',Search,'violet',reads,'']]:[]),
   ['Thay đổi đã lưu',FilePenLine,'blue',edits,'Chưa ghi nhận thay đổi mã'],
   ['Kiểm thử',FlaskConical,tests.length&&passed.length===tests.length?'green':'violet',tests,'Chưa có kết quả kiểm thử'],
   ...(errors.length?[['Cần xem lại',AlertCircle,'red',errors,'']]:[])
 ]
 return <div className="path-middle">
   <button className="path-hub" onClick={()=>go(1,focus)}><Workflow size={18}/>{focus.agent||'AI'} · {explainActivity(items.find(e=>!e.lifecycle)||focus).heading}<ArrowUpRight size={15}/></button>
   <div className="path-branches proof-branches">{groups.map(([name,Icon,color,events,empty])=>{
     const rows=events.map((e,i)=><button key={i} className="proof-row" onClick={()=>go(e.file?3:1,e)}>
       <strong>{e.action?(e.name||e.file||e.action):e.test||explainActivity(e).heading} ↗</strong>
       <span>{e.action?e.reasons?.[0]||e.file:e.failed?'Công cụ báo lỗi':e.exit===0?'Lệnh thành công':e.exit!=null?'Mã thoát '+e.exit:explainActivity(e).status}</span>
       {e.file&&<code>{e.file}</code>}
     </button>)
     return <div className="path-leg" key={name}><div className={'path-step '+color}>
       <span><Icon size={17}/>{name}<em>{events.length}</em></span>
       {rows.length?rows.slice(0,2):<span className="proof-empty">{empty}</span>}
       {rows.length>2&&<details><summary>Xem thêm {rows.length-2}</summary>{rows.slice(2)}</details>}
     </div></div>
   })}</div>
   <div className="proof-note">Cùng tác vụ · Chưa xác nhận kiểm thử bao phủ từng bước</div>
 </div>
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
     <b><FileCode2 size={15} aria-hidden="true"/>{path.split('/').at(-1)}</b>
     {scale>0&&<code>{c.owner?c.owner+'.':''}{c.fn||c.name||c.label}{c.fn||c.name?'()':''}</code>}
     {(scale>1||observed&&scale===1)&&<small>{c.order?'#'+c.order+' · ':''}{c.line?'Dòng '+c.line:''} {c.elapsed!=null?c.elapsed+' ms':''}</small>}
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
   return <button className="event-line file-evidence" key={path} onClick={()=>go(3,e)}><FileCode2 size={16} aria-hidden="true"/><span>{path}</span><small>{e.diff?'Có diff':'Xem bằng chứng'}</small><ArrowUpRight size={14} aria-hidden="true"/></button>
 })}</>
}

function FunctionList({index,info,go}){
 const [filter,setFilter]=useState('')
 const functions=index.rows.filter(a=>info.prefix+a[0]===info.file)
 if(!functions.length)return <p>Chưa có hàm được lập chỉ mục cho tệp này.</p>
 const shown=functions.filter(a=>[a[4],a[1]].join('.').toLowerCase().includes(filter.toLowerCase().trim()))
 return <section className="function-list">
   <div><strong>Hàm trong tệp ({functions.length})</strong>
     <label><Search aria-hidden="true" size={15}/><input type="search" name="symbol" autoComplete="off" aria-label="Tìm hàm trong tệp" placeholder="Tìm hàm…" value={filter} onChange={e=>setFilter(e.target.value)}/></label></div>
   {!shown.length&&<p>Không tìm thấy hàm phù hợp.</p>}
   {shown.map((a,k)=><button key={k} onClick={()=>go(3,{file:info.file,fn:a[1],line:a[2],owner:a[4],staticOnly:true})}><Braces aria-hidden="true" size={16}/><code>{a[4]?a[4]+'.':''}{a[1]}()</code><small>Dòng {a[2]}</small></button>)}
 </section>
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
 const [snippet,set]=useState(null)
 const lines=snippet?.version===index.version&&snippet?.row===info.row?snippet?.lines:null
 const r=index.rows[info.row]
 useEffect(()=>{
   let active=true
   set(null)
   if(r&&window.codeBranchDesktop)window.pywebview.api.source_lines(index.version,info.row).then(v=>{if(active)set({version:index.version,row:info.row,lines:v})}).catch(()=>{})
   return ()=>{active=false}
 },[index.version,info.row])
 const edits=focus.runtime?matches.filter(e=>e.diff):focus.diff?[focus]:info.edits.filter(e=>e.diff)
 return <>
  <div className="trace-tools"><button onClick={()=>go(2,focus)}>← Kiến trúc</button></div>
  <h2 className="source-title"><FileCode2 aria-hidden="true" size={21}/>{info.file||'Chưa xác định tệp'}</h2>
  <code>{focus.owner?focus.owner+'.':''}{focus.fn||focus.name||focus.label}{r?' · dòng '+r[2]:''}</code>
  {focus.runtime&&<p>{!focus.aiRun?'Lượt chạy độc lập · Chưa có liên kết với tác vụ AI.':
    !record?'Đang đối chiếu tác vụ AI…':record.unavailable?'Không đọc được tác vụ AI liên kết.':
    matches.length?'Khớp tên hàm và phiên bản tệp với '+matches.length+' thay đổi trong tác vụ #'+focus.aiRun.slice(-6):
    'Đã liên kết tác vụ nhưng chưa xác định được thay đổi khớp phiên bản hàm.'}</p>}
  {edits.map((e,i)=><section key={i}><h3>Thay đổi đã ghi · {e.name}</h3><pre>{e.diff.split('\n').map((s,k)=><div key={k} className={s.startsWith('+')?'added':s.startsWith('-')?'removed':''}>{s||' '}</div>)}</pre>{e.truncated&&<p>Bản ghi đã cắt bớt diff.</p>}</section>)}
  {!edits.length&&<p>Không có diff liên kết trực tiếp với lựa chọn này.</p>}
  {lines?<><h3>Mã hiện tại · có thể khác phiên bản khi chạy</h3><pre>{lines.map((s,k)=><div className={focus.line===r[2]+k?'selected-source':''} key={k}><span>{r[2]+k}</span><code dangerouslySetInnerHTML={{__html:hljs.highlight(s,{language:sourceLanguage(info.file)}).value}}/></div>)}</pre></>:r?<p>Chưa có nội dung mã khớp phiên bản trong chỉ mục.</p>:null}
  {!r&&info.file&&<FunctionList key={info.file} index={index} info={info} go={go}/>}
  {origin&&!origin.staticOnly&&<Requirement task={origin.task}/>}
  <h3>Kiểm thử cùng tác vụ và agent</h3>
  {tests.length?tests.map((e,i)=><p key={i}>{e.test} · {e.exit==null?'Chưa có mã thoát':'Mã thoát '+e.exit}</p>):<p>Chưa có kết quả kiểm thử liên kết.</p>}
  {tests.length>0&&<p>Chưa xác định kiểm thử nào bao phủ hàm này.</p>}
 </>
}

export function Engineering({items,layer,focus,go,index,prefix,projectId,archived}){
 const event=focus||items.find(e=>e.action)||items[0]
 if(!event)return <div className="engineering">Chưa có hoạt động.</div>
 if(event.staticOnly)items=[]
 else if(!event.runtime)items=taskItems(items,event)
 const info=inspectTrace(items,event,index,prefix)
 const props={items,focus:event,go,index,info,projectId}
 return <div className="engineering">{layer===2?<Architecture {...props}/>:layer===3?<Source {...props}/>:<>
   <div className="task-canvas">
   <Requirement task={event.task} live={!archived}><WorkBranches {...props}/></Requirement>
   <details className="work-details"><summary>Chi tiết kỹ thuật · {items.length} sự kiện</summary>
   {event.file&&<button className="event-line selected-event" onClick={()=>go(3,event)}>Đang xem · {info.file} {event.name?' · '+event.name+'()':''} ↗</button>}
   <FileList {...props}/>
   <h3>Hoạt động theo thời gian</h3>
   {[...items].reverse().map((e,i)=>{const a=explainActivity(e);return <button key={i} className={'event-line '+a.tone+(e===event?' selected-event':'')} onClick={()=>go(e.file?3:1,e)}>{a.time} · {a.actor} · {a.heading} · {a.status}</button>})}
   </details></div>
 </>}</div>
}
