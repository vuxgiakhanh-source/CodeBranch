import {MindMap,useDiagramPan} from './page-map.jsx'
import {cleanMessage,messageHtml,latestExchange,proposedFlow} from './chat-view.mjs'
import {shortFile,turnImpact} from './flow-work.mjs'
import {ArrowRight,FileText,Database,Settings2,Palette,Monitor,FileCode2,Braces,MessageSquare,FilePenLine,Search,Terminal,FlaskConical,AlertCircle,ArrowUpRight,Bot,Workflow,Paintbrush} from 'lucide-react'
window.messageHtml=messageHtml
import hljs from 'highlight.js/lib/core'
import javascript from 'highlight.js/lib/languages/javascript'
import typescript from 'highlight.js/lib/languages/typescript'
import python from 'highlight.js/lib/languages/python'
import go from 'highlight.js/lib/languages/go'
import java from 'highlight.js/lib/languages/java'
import rust from 'highlight.js/lib/languages/rust'
import csharp from 'highlight.js/lib/languages/csharp'
import php from 'highlight.js/lib/languages/php'
import c from 'highlight.js/lib/languages/c'
import cpp from 'highlight.js/lib/languages/cpp'
import 'highlight.js/styles/github.css'
import React,{useEffect,useState} from 'react'
import {inspectTrace,explainActivity,taskItems,matchingCalls} from './activity.mjs'

hljs.registerLanguage('python',python)
hljs.registerLanguage('javascript',javascript)
hljs.registerLanguage('typescript',typescript)
hljs.registerLanguage('go',go)
hljs.registerLanguage('java',java)
hljs.registerLanguage('rust',rust)
hljs.registerLanguage('csharp',csharp)
hljs.registerLanguage('php',php)
hljs.registerLanguage('c',c)
hljs.registerLanguage('cpp',cpp)
hljs.registerLanguage('plain',()=>({contains:[]}))
function sourceLanguage(path){
 const ext=path?.split('.').at(-1)?.toLowerCase()
 if(['ts','tsx','mts','cts'].includes(ext))return 'typescript'
 if(['js','mjs','jsx','cjs'].includes(ext))return 'javascript'
 return ({py:'python',go:'go',java:'java',rs:'rust',cs:'csharp',php:'php',c:'c',h:'c',cpp:'cpp',cc:'cpp',cxx:'cpp',hpp:'cpp'})[ext]||'plain'
}
export const highlightSource=(code,file)=>hljs.highlight(code,{language:sourceLanguage(file)}).value
// The user's own words for one turn, read from the conversation it belongs to.
export function useExchange(task,live=false){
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
 return result?.task===task?result:null
}
export const firstLine=text=>cleanMessage(text||'').text.split('\n').find(line=>line.trim())||''
function Requirement({task,review,live=false,children}){
 const exchange=useExchange(review?null:task,live)
 const current=review||exchange
 const request=current?.request||(!task?'Chưa có mã tác vụ.':current?'Chưa tìm thấy yêu cầu khớp lượt này.':'Đang đối chiếu cuộc trò chuyện…')
 return <div className="task-path">
   <div className="work-intent"><Workflow size={18}/><strong>{firstLine(request).slice(0,125)}</strong></div>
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

function ArchitectureDiagram({viewKey,...props}){
 const {canvas,startPan,resetView}=useDiagramPan(viewKey)
 return <div className="bm-canvas architecture-map" ref={canvas} onPointerDown={startPan}>
   <MindMap {...props} resetView={resetView}/>
 </div>
}

const kindIcons={'Tài liệu':FileText,'Kiểm thử':FlaskConical,'Cơ sở dữ liệu':Database,'Kiểu dáng':Palette,'Cấu hình':Settings2,'Giao diện':Monitor}
const statusTone={'Đã lưu':'saved','Yêu cầu sửa':'asked','Báo lỗi':'failed'}
function ImpactFile({file,go}){
 const Icon=kindIcons[file.kind]||FileCode2
 return <button type="button" className={'impact-file '+(statusTone[file.status]||'seen')} title={file.path} onClick={()=>go(3,file.event)}>
   <Icon size={18} aria-hidden="true"/>
   <span><strong>{shortFile(file.path)}</strong>{file.path.includes('/')&&<small>{file.path}</small>}</span>
   <em>{file.status==='Nhắc tới'?file.kind:file.status}{file.fromTurn&&<small>Nhật ký phiên</small>}</em>
 </button>
}
function ImpactLinks({links,label,empty,tone,go}){
 const [all,showAll]=useState(false)
 const shown=all?links:links.slice(0,4)
 return <div className={'impact-links '+tone}>
   <h4>{label}<b>{links.length}</b></h4>
   {shown.map(link=><button type="button" key={link.path} title={link.path+' · '+link.event.fn+'()'} onClick={()=>go(3,link.event)}>
     <strong>{shortFile(link.path)}</strong><small>{link.event.fn}()</small></button>)}
   {links.length>4&&<button type="button" className="impact-more" onClick={()=>showAll(!all)}>{all?'Thu gọn':'Xem thêm '+(links.length-4)+' tệp'}</button>}
   {!links.length&&<p>{empty}</p>}
 </div>
}
// The question behind this layer: if this file changed, what else should be checked?
function TurnImpact({items,index,prefix,go}){
 const {changed,mentioned,review}=turnImpact(items,index,prefix)
 const linked=changed.filter(file=>file.callers.length||file.callees.length)
 const alone=changed.filter(file=>!linked.includes(file))
 const saved=changed.filter(file=>file.status==='Đã lưu').length
 const groups=new Map()
 for(const file of alone){
   if(!groups.has(file.kind))groups.set(file.kind,[])
   groups.get(file.kind).push(file)
 }
 return <section className="turn-impact">
   <div className="impact-head"><h2>Lượt này ảnh hưởng tới đâu?</h2>
     {changed.length>0&&<ul><li className="changed"><b>{saved}</b> tệp đã lưu{changed.length>saved&&' · '+(changed.length-saved)+' chưa xác nhận'}</li>
       {review.length>0&&<li className="review"><b>{review.length}</b> tệp nên kiểm tra lại</li>}</ul>}
   </div>
   {linked.length>0&&<p>Cột trái đang gọi vào tệp AI sửa, nên có thể hỏng theo. Cột phải là phần tệp đó dùng tới. Đọc từ mã hiện tại, có thể sót lời gọi động và component dùng qua thẻ JSX.</p>}
   {!changed.length&&<p>Chưa ghi nhận thay đổi tệp trong lượt này.</p>}
   {linked.map(file=><article key={file.path}>
     <ImpactLinks links={file.callers} label="Nơi gọi vào" empty="Chưa thấy tệp nào gọi vào" tone="in" go={go}/>
     <ArrowRight className="impact-arrow" size={20} aria-hidden="true"/>
     <ImpactFile file={file} go={go}/>
     <ArrowRight className="impact-arrow" size={20} aria-hidden="true"/>
     <ImpactLinks links={file.callees} label="Dùng tới" empty="Không gọi tệp khác" tone="out" go={go}/>
   </article>)}
   {alone.length>0&&<section><h3>{linked.length?'Chưa thấy tệp khác gọi tới':'Tệp trong lượt'}</h3>
     {!linked.length&&<p>{alone.every(file=>file.kind==='Tài liệu')?'Chỉ là tài liệu nên không ảnh hưởng tới mã đang chạy.':'Chưa tìm thấy tệp nào gọi tới các tệp này. Có thể sót lời gọi động và component dùng qua thẻ JSX.'}</p>}
     <div className="impact-tree">
       <div className="impact-origin"><FileText size={20}/><strong>{alone.length} tệp</strong><small>Nhóm theo vai trò</small></div>
       <div className="impact-branches">{[...groups].sort((a,b)=>b[1].length-a[1].length).map(([kind,files])=>{
         const Icon=kindIcons[kind]||FileCode2
         return <div className="impact-branch" key={kind}><div><Icon size={18}/>{kind} · {files.length}</div>
           <div>{files.map(file=><ImpactFile key={file.path} file={file} go={go}/>)}</div></div>
       })}</div>
     </div></section>}
   {mentioned.length>0&&<details open={!changed.length||undefined}><summary>AI chỉ đọc hoặc nhắc tới · {mentioned.length} tệp</summary>
     <div className="impact-grid">{mentioned.map(file=><ImpactFile key={file.path} file={file} go={go}/>)}</div></details>}
 </section>
}

function Architecture({focus,items,go,info,index}){
 const [scale,set]=useState(1)
 const [staticView,change]=useState(false)
 const observed=focus.runtime&&!staticView
 const incoming=observed?info.before:info.related.filter(r=>r.incoming)
 const outgoing=observed?info.after:info.related.filter(r=>!r.incoming)
 const targets=new Map([['start',focus]])
 const label=event=>scale&&event.fn?event.fn+'()':(info.path(event)||'Chưa xác định tệp').split('/').at(-1)
 const branches=[
   ['incoming',incoming,'Gọi vào','#5263b6'],
   ['outgoing',outgoing,'Gọi ra','#16796e']
 ].filter(([,events])=>events.length).map(([id,events,title,color])=>{
   const list=scale?events:[...new Map(events.map(event=>[info.path(event),event])).values()]
   return {id,label:title,color,Icon:FileCode2,sub:list.length+' '+(scale?'lời gọi':'tệp'),
     leaves:list.map((event,i)=>{
       const key=id+'-'+i
       targets.set(key,event)
       const detail=scale>1||observed&&scale===1?[event.order&&'#'+event.order,event.line&&'dòng '+event.line,event.elapsed!=null&&event.elapsed+' ms'].filter(Boolean):[]
       return {id:key,label:label(event),hint:[info.path(event),...detail].filter(Boolean).join(' · '),detail:detail.join(' · ')}
     })}
 })
 const turn=!focus.runtime&&!focus.staticOnly&&items.length>0
 const impact=turn&&<TurnImpact items={items} index={index} prefix={info.prefix} go={go}/>
 if(turn&&!branches.length)return <div className="architecture-empty">{impact}</div>
 return <>
   {(focus.runtime||branches.length>0)&&<div className="trace-tools">
     {focus.runtime&&<button onClick={()=>change(!staticView)}>{staticView?'Xem lần chạy':'Xem phụ thuộc hiện tại'}</button>}
     {branches.length>0&&<select aria-label="Mức chi tiết" value={scale} onChange={e=>set(Number(e.target.value))}>{['Tệp','Hàm','Lời gọi và dòng'].map((s,i)=><option key={i} value={i}>{s}</option>)}</select>}</div>}
   <h2>{observed?'Ai gọi '+label(focus)+' trong lần chạy này?':label(focus)+' liên hệ với đâu?'}</h2>
   {branches.length>0?<><p>{observed?'Chỉ hiển thị các lời gọi có quan hệ cha và con trong bản ghi.':'Phân tích tĩnh có thể bỏ sót lời gọi động. Phụ thuộc chưa chứng minh có ảnh hưởng khi chạy.'}</p>
     <ArchitectureDiagram viewKey={focus.id} topics={branches} title={label(focus)} rootDetail={info.path(focus)?.split('/').at(-1)}
       splitAt={incoming.length?1:0} pick="start"
       caption={observed?'Lời gọi trực tiếp đã ghi':'Phụ thuộc trực tiếp từ mã'}
       show={id=>{if(targets.has(id))go(3,targets.get(id))}}/>
   </>:<section className="architecture-empty">
     <p>{observed?'Chưa ghi nhận lời gọi cha hoặc con cho bước này.':'Chưa tìm thấy quan hệ gọi trực tiếp cho mục này.'}</p>
     {info.path(focus)&&<button className="event-line file-evidence" onClick={()=>go(3,focus)}>
       <FileCode2 size={18} aria-hidden="true"/><span>{info.path(focus)}</span>
       <small>Mở mã nguồn</small><ArrowUpRight size={14} aria-hidden="true"/>
     </button>}
   </section>}
   {impact}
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

export function RecordedDiff({event,heading}){
 return <section className="recorded-diff">
   <h3>{heading}</h3>
   <pre tabIndex={0}>{event.diff.split('\n').map((line,i)=><div key={i}
     className={line.startsWith('+')?'added':line.startsWith('-')?'removed':''}>{line||' '}</div>)}</pre>
   {event.truncated&&<p>Bản ghi đã cắt bớt diff.</p>}
 </section>
}

function DocumentPreview({text}){
 const [raw,setRaw]=useState(false)
 const host=React.useRef()
 const lines=text.split('\n')
 const title=line=>line.match(/^#{1,6}\s+(.+)/)
 const headings=lines.flatMap((line,i)=>title(line)?[[i,title(line)[1]]]:[])
 function jump(i){host.current.children[i]?.scrollIntoView({block:'nearest'})}
 function flip(){
   const parent=host.current
   const edge=Math.max(parent.parentElement.getBoundingClientRect().top,parent.getBoundingClientRect().top)
   const i=Array.from(parent.children).findIndex(el=>el.getBoundingClientRect().bottom>edge)
   setRaw(!raw)
   requestAnimationFrame(()=>{if(host.current&&i>=0)jump(i)})
 }
 return <><div className="doc-actions">
   {!!headings.length&&<select aria-label="Mục lục" value="" onChange={e=>jump(Number(e.target.value))}><option value="" disabled>Mục lục</option>{headings.map(([i,name])=><option key={i} value={i}>{name}</option>)}</select>}
   <button onClick={flip}>{raw?'Xem tài liệu':'Mã gốc'}</button></div>
   <div className={'doc-lines'+(raw?' raw':'')} ref={host}>{lines.map((line,i)=><div key={i} className={!raw&&title(line)?'doc-heading':''}>{raw?line:(title(line)?.[1]||line).split(/(\*\*[^*]+\*\*|\x60[^\x60]+\x60)/g).map((part,k)=>k%2?part.startsWith('**')?<strong key={k}>{part.slice(2,-2)}</strong>:<code key={k}>{part.slice(1,-1)}</code>:part)}</div>)}</div></>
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
 const documentView=!r&&!focus.runtime&&!edits.length&&/\.(mdx?|rst)$/i.test(info.file)
 const stylesheetView=!r&&!focus.runtime&&/\.css$/i.test(info.file)
 const filePreview=documentView||stylesheetView
 const [document,setDocument]=useState(null)
 useEffect(()=>{
   let active=true
   if(filePreview&&window.codeBranchDesktop){
     window.pywebview.api.source_document(projectId,info.file)
       .then(data=>{if(active)setDocument({projectId,file:info.file,data})})
       .catch(()=>{if(active)setDocument({projectId,file:info.file,data:null})})
   }
   return ()=>{active=false}
 },[projectId,info.file,filePreview])
 const preview=document?.projectId===projectId&&document?.file===info.file?document:undefined
 if(documentView)return <section className="source-document">
   <div className="source-document-heading">
     <h2 className="source-title"><FileCode2 size={21} aria-hidden="true"/>{info.file}</h2>
     <button onClick={()=>go(2,focus)}>← Kiến trúc</button>
   </div>
   <p>Tài liệu hiện tại trong dự án</p>
   {preview?.data?<><DocumentPreview key={info.file} text={preview.data.text}/>{preview.data.truncated&&<p>Bản xem trước giới hạn ở 64 KiB đầu tệp.</p>}</>:
     <p>{preview||!window.codeBranchDesktop?'Không mở được bản xem trước của tệp này.':'Đang đọc tài liệu…'}</p>}
   {origin?.task&&<details><summary>Yêu cầu của lượt</summary><Requirement task={origin.task} review={origin.review}/></details>}
   {tests.length>0&&<section><h3>Kiểm thử cùng tác vụ và agent</h3>
     {tests.map((test,i)=><p key={i}>{test.test} · {test.exit==null?'Chưa có mã thoát':'Mã thoát '+test.exit}</p>)}</section>}
 </section>
 return <>
  <div className="trace-tools"><button onClick={()=>go(2,focus)}>← Kiến trúc</button></div>
  <h2 className="source-title"><FileCode2 aria-hidden="true" size={21}/>{info.file||'Chưa xác định tệp'}</h2>
  <code>{focus.owner?focus.owner+'.':''}{focus.fn||focus.name||focus.label}{r?' · dòng '+r[2]:''}</code>
  {focus.runtime&&<p>{!focus.aiRun?'Lượt chạy độc lập · Chưa có liên kết với tác vụ AI.':
    !record?'Đang đối chiếu tác vụ AI…':record.unavailable?'Không đọc được tác vụ AI liên kết.':
    matches.length?'Khớp tên hàm và phiên bản tệp với '+matches.length+' thay đổi trong tác vụ #'+focus.aiRun.slice(-6):
    'Đã liên kết tác vụ nhưng chưa xác định được thay đổi khớp phiên bản hàm.'}</p>}
  {edits.map((e,i)=><RecordedDiff key={i} event={e} heading={'Thay đổi đã ghi · '+(e.name||e.file)}/>)}
  {!edits.length&&<p>Không có diff liên kết trực tiếp với lựa chọn này.</p>}
  {lines?<><h3>Mã hiện tại · có thể khác phiên bản khi chạy</h3><pre>{lines.map((s,k)=><div className={focus.line===r[2]+k?'selected-source':''} key={k}><span>{r[2]+k}</span><code dangerouslySetInnerHTML={{__html:highlightSource(s,info.file)}}/></div>)}</pre></>:r?<p>Chưa có nội dung mã khớp phiên bản trong chỉ mục.</p>:null}
  {stylesheetView?<section className="source-document">
    <h3>CSS hiện tại trong dự án</h3>
    {preview?.data?<><pre tabIndex={0}>{preview.data.text}</pre>{preview.data.truncated&&<p>Bản xem trước giới hạn ở 64 KiB đầu tệp.</p>}</>:
      <p>{preview||!window.codeBranchDesktop?'Không mở được bản xem trước của tệp CSS.':'Đang đọc tệp CSS…'}</p>}
  </section>:!r&&info.file&&<FunctionList key={info.file} index={index} info={info} go={go}/>}
  {origin&&!origin.staticOnly&&<Requirement task={origin.task} review={origin.review}/>}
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
   <Requirement task={event.task} review={event.review} live={!archived}><WorkBranches {...props}/></Requirement>
   <details className="work-details"><summary>Chi tiết kỹ thuật · {items.length} sự kiện</summary>
   {event.file&&<button className="event-line selected-event" onClick={()=>go(3,event)}>Đang xem · {info.file} {event.name?' · '+event.name+'()':''} ↗</button>}
   <FileList {...props}/>
   <h3>Hoạt động theo thời gian</h3>
   {[...items].reverse().map((e,i)=>{const a=explainActivity(e);return <button key={i} className={'event-line '+a.tone+(e===event?' selected-event':'')} onClick={()=>go(e.file?3:1,e)}>{a.time} · {a.actor} · {a.heading} · {a.status}</button>})}
   </details></div>
 </>}</div>
}
