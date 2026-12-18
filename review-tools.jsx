import {broken,chronological,eventStamp} from './review-visual.mjs'
import React,{useEffect,useState,useRef} from 'react'
import {createRoot} from 'react-dom/client'
import {ChevronRight} from 'lucide-react'
import {coverage} from './review-tools.mjs'
import {reviewOutcome,testVerdict} from './flow-work.mjs'
import {ResultMap} from './result-map.jsx'
import {Comparison,ReviewTabs} from './comparison.jsx'
import './review-tools.css'

function Evidence({match:m,openFile}){
 return <button className="audit-match" onClick={()=>openFile(m.path,m.line)}>
   <small>{m.kind}</small><b>{m.path} ↗</b>{m.line&&<code>{m.line}</code>}
 </button>
}
function Checks({selection,data,openFile,scope,markScope}){
 const rows=React.useMemo(()=>coverage(selection.text,data.files,data.runs),[selection,data])
 const [marks,setMarks]=useState(null)
 const [error,setError]=useState('')
 const [saving,setSaving]=useState(false)
 const tests=(data.runs||[]).filter(r=>r.test)
 const linked=rows.filter(r=>r.linked).length
 const api=window.pywebview.api
 useEffect(()=>{
   let active=true
   api.review_marks(markScope).then(r=>{
     if(active){setMarks(r.marks||{});setError(r.error||'')}
   }).catch(()=>{if(active)setError('Chưa tải được đánh giá.')})
   return ()=>{active=false}
 },[])
 async function mark(i,value){
   setSaving(true)
   try{
     const result=await api.review_marks(markScope,{...marks,[i]:value})
     if(result.error)setError(result.error)
     else {setMarks(result.marks);setError('')}
   }catch{setError('Không lưu được đánh giá.')}
   finally{setSaving(false)}
 }
 return <>
  <h3>{linked}/{rows.length} ý có mã hoặc lệnh liên quan · {Object.values(marks||{}).filter(v=>v==='yes').length} ý bạn đã xác nhận</h3>
  <p>Gợi ý theo từ khóa, lời gọi và chuỗi trong mã. Bấm vào dòng sửa để kiểm tra trước khi xác nhận.</p>
  {error&&<p role="alert">{error}</p>}
  {rows.map(({request,matches,linked,wantTest,command,run,manual},i)=><section className="audit-card" key={i}>
    <div className="audit-row"><strong>{i+1}. {request}</strong>
    <select aria-label={'Đánh giá ý '+(i+1)} value={marks?.[i]||''} disabled={!marks||saving} onChange={e=>mark(i,e.target.value)}>
     <option value="">Chưa xác nhận</option><option value="yes">Đã đáp ứng</option><option value="no">Còn thiếu</option><option value="partial">Mới làm một phần</option>
    </select></div>
    {manual?<small>Đối chiếu với thao tác và câu trả lời của AI.</small>:command?(run?<><p>Lệnh cùng loại · {run.label} · {run.summary||run.state==='failed'&&'Báo lỗi'||(Number.isInteger(run.code)?'Mã thoát '+run.code:'Chưa rõ kết quả')}</p>
      <small>Cần đối chiếu đối số và phạm vi kiểm thử. {data.editedAfterTest?'Đã sửa thêm sau kiểm thử.':''}</small></>:<span className="audit-warn">Chưa ghi nhận lệnh kiểm thử này</span>):
      !matches.length&&<span className="audit-warn">Chưa tìm thấy thay đổi khớp</span>}
    {!linked&&matches.length>0&&<span className="audit-warn">{wantTest?'Chưa thấy mã kiểm thử phù hợp.':matches.every(m=>m.test)?'Chỉ khớp tệp kiểm thử. Chưa thấy mã thực hiện.':matches.every(m=>m.line?.startsWith('-'))?'Chỉ khớp dòng bị xóa.':'Chưa đủ bằng chứng trong mã triển khai.'}</span>}
    {matches.length>0&&<Evidence match={matches[0]} openFile={openFile}/>}
    {matches.length>1&&<details><summary>Thêm {matches.length-1} tệp liên quan</summary>{matches.slice(1).map(m=><Evidence key={m.path} match={m} openFile={openFile}/>)}</details>}
  </section>)}
  <h3>Kiểm thử của cả lượt</h3>
  {data.editedAfterTest&&<p className="audit-warn">Đã sửa thêm sau lần kiểm thử. Cần kiểm tra lại.</p>}
  {tests.length?tests.map((r,i)=><p key={r.id||i}>{i+1}. {r.label} · {r.state==='failed'?'Có lỗi · ':''}{r.summary||(Number.isInteger(r.code)?'Mã thoát '+r.code:'Chưa có thống kê')}</p>):<p>Chưa ghi nhận kiểm thử.</p>}
  <p>Kết quả chung chưa xác minh từng ý. Đánh giá của bạn gắn với dữ liệu lượt này.</p>
 </>
}


import {layoutIssues,pixelChanges} from './review-tools.mjs'
const baselines=new Map(),pictures=new Map()
const armed=new Map(),automatic=new Map()
const cameraKey=s=>JSON.stringify([s.project,s.provider,s.thread])
const turnKey=scope=>JSON.stringify(scope.slice(0,4))
export function takeComparison(target){
 const key=cameraKey(target),shot=armed.get(key)
 armed.delete(key)
 return shot&&Date.now()<shot.expires?shot:null
}
export async function finishComparison(target,result,shot){
 if(!shot||target.provider!=='codex'||!result.completed||!result.turnId||
    !result.threadId||(target.thread&&target.thread!==result.threadId)||Date.now()>shot.expires)return
 const key=turnKey([target.project,result.threadId,result.turnId,target.provider])
 const pair=[shot.src,null]
 automatic.set(key,pair)
 if(automatic.size>8)automatic.delete(automatic.keys().next().value)
 try{
   const next=await window.pywebview.api.review_window(target.project,shot.choice)
   if(next.image&&automatic.get(key)===pair)automatic.set(key,[shot.src,next.image])
 }catch{}
}
function Capture({title,image,onImage,project}){
 const [choices,set]=useState(null),[error,fail]=useState('')
 const [busy,wait]=useState(false)
 const file=useRef()
 async function take(choice){
   wait(true);fail('')
   try{
     const result=await window.pywebview.api.review_window(project,choice)
     if(result.error)throw Error(result.error)
     if(choice){onImage(result.image,choice);set(null)}
     else set(result.choices)
   }catch(e){fail(e.message||'Không chụp được cửa sổ. Hãy mở tệp ảnh.')}
   finally{wait(false)}
 }
 return <section className="audit-card">
  <div className="audit-row"><b>{title}</b>
   <button disabled={busy} onClick={()=>take(null)}>Chọn cửa sổ</button>
   <button onClick={()=>file.current.click()}>Mở ảnh</button>
   {image&&<button onClick={()=>onImage(null)}>Bỏ ảnh</button>}
   <input hidden ref={file} type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{
     const f=e.target.files[0];e.target.value=''
     if(!f)return
     if(f.size>12*1024*1024||!/^image\/(png|jpeg|webp)$/.test(f.type))return fail('Chọn ảnh PNG, JPEG hoặc WebP tối đa 12 MB.')
     const reader=new FileReader()
     reader.onload=()=>{fail('');onImage(reader.result)}
     reader.readAsDataURL(f)
   }}/>
  </div>
  {choices&&<select disabled={busy} aria-label={'Chụp '+title} value="" onChange={e=>take(choices[+e.target.value])}>
    <option value="" disabled>Chọn để chụp ngay phần nội dung</option>
    {choices.map((w,i)=><option key={w.id} value={i}>{w.title} · {w.pid}</option>)}
  </select>}
  {error&&<p role="alert">{error}</p>}
  {image&&<img src={image} alt={title}/>}
 </section>
}
function Delta({pair}){
 const canvas=useRef()
 const [status,set]=useState('')
 useEffect(()=>{
   let active=true
   const imgs=pair.map(src=>{const img=new Image();img.src=src;return img})
   Promise.all(imgs.map(img=>img.decode())).then(()=>{
     if(!active)return
     const [a,b]=imgs
     if(a.width!==b.width||a.height!==b.height)return set('Kích thước khác nhau. Chụp lại cùng kích thước để đánh dấu vùng đổi.')
     const scale=Math.min(1,1440/a.width,1100/a.height)
     const el=canvas.current,w=el.width=Math.max(1,Math.round(a.width*scale)),h=el.height=Math.max(1,Math.round(a.height*scale))
     const ctx=el.getContext('2d',{willReadFrequently:true})
     const [left,right]=imgs.map(img=>{ctx.clearRect(0,0,w,h);ctx.drawImage(img,0,0,w,h);return ctx.getImageData(0,0,w,h).data})
     const {count,tiles}=pixelChanges(left,right,w,h)
     ctx.fillStyle='rgba(245,117,16,.38)'
     const cols=Math.ceil(w/16)
     for(const id of tiles)ctx.fillRect(id%cols*16,Math.floor(id/cols)*16,16,16)
     set(count?'Màu cam đánh dấu vùng thay đổi trên ảnh sau · '+count.toLocaleString('vi')+' điểm ảnh khác trong khung so sánh':'Không thấy khác biệt vượt ngưỡng màu.')
   }).catch(()=>active&&set('Không giải mã được ảnh.'))
   return ()=>{active=false}
 },[pair])
 return <><p>{status}</p><canvas aria-label="Vùng ảnh thay đổi" ref={canvas}/></>
}
function safePage(source){
 const t=document.createElement('template')
 t.innerHTML=source
 t.content.querySelectorAll('script,iframe,frame,object,embed,meta,link,base,svg,math,template,audio,video').forEach(e=>e.remove())
 for(const el of t.content.querySelectorAll('*')){
   for(const a of [...el.attributes])if(/^on|^(src|srcset|href|action|formaction|background|autofocus|ping)$/i.test(a.name))el.removeAttribute(a.name)
 }
 return '<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; form-action \'none\'; base-uri \'none\'">'+t.innerHTML
}
function HtmlPair({entry}){
 const [width,set]=useState(390),[rows,update]=useState([])
 const issues=rows[0]&&rows[1]?layoutIssues(...rows):[]
 function measure(frame,i){
   const doc=frame.contentDocument
   const items=[...doc.querySelectorAll('button,input,select,textarea,a,p,h1,h2,h3,label,span,div')].slice(0,600).flatMap((el,j)=>{
     const r=el.getBoundingClientRect()
     if(!r.width||!r.height)return []
     const control=el.matches('button,input,select,textarea,a')
     return [{...r.toJSON(),id:el.id||el.tagName+j,control,label:(el.innerText||el.name||el.id||el.tagName).trim().slice(0,42),
       clipped:(control||!el.children.length)&&(el.scrollWidth>el.clientWidth+2||el.scrollHeight>el.clientHeight+2)&&el.clientWidth>0,
       offscreen:r.x<0||r.right>doc.documentElement.clientWidth+1}]
   })
   update(prev=>{const next=prev.slice();next[i]=items;return next})
 }
 return <>
   <div className="audit-row"><b>{entry.path}</b><select aria-label="Chiều rộng xem thử" value={width} onChange={e=>{update([]);set(+e.target.value)}}>{[390,768,1200].map(w=><option key={w} value={w}>{w} px</option>)}</select></div>
   <p>HTML tĩnh dựng từ bản hiện tại và thao tác đảo diff. Giữ các thay đổi khác. Không chạy script hoặc tải tài nguyên ngoài.</p>
   {issues.map(([r,label],i)=><p key={i} className="audit-warn">{label} · {r.label} ({Math.round(r.x)}, {Math.round(r.y)})</p>)}
   {rows[0]&&rows[1]&&!issues.length&&<p>Chưa phát hiện lỗi bố cục mới ở kích thước này.</p>}
   <div className="audit-pair">{[entry.before,entry.after].map((s,i)=><div key={width+'-'+i}><strong>{i?'Sau':'Trước (dựng lại)'}</strong>
    <div className="audit-frame"><div style={{position:'relative',width}}>
     <iframe tabIndex={-1} title={i?'Sau':'Trước'} sandbox="allow-same-origin" referrerPolicy="no-referrer" width={width} height="600" srcDoc={safePage(s)} onLoad={e=>measure(e.currentTarget,i)}/>
     {!!i&&issues.map(([r],k)=><i key={k} style={{left:r.x,top:r.y,width:r.width,height:r.height}}/>)}
    </div></div>
   </div>)}</div>
 </>
}
function Visual({scope,selection,data}){
 const [project,thread,turn,provider]=scope
 const key=JSON.stringify(scope),base=provider==='codex'?cameraKey(selection):cameraKey({...selection,thread:null})
 const camera=cameraKey(selection)
 const [armedNow,arm]=useState(()=>armed.get(camera)?.expires>Date.now())
 const [pair,set]=useState(()=>turn?pictures.get(key)||automatic.get(turnKey(scope))||[null,null]:[baselines.get(camera)?.src,null])
 const [pages,load]=useState(null)
 function put(i,src,choice){
   const next=pair.slice();next[i]=src;set(next)
   if(!turn){
     arm(false)
     armed.delete(camera)
     if(src){
       baselines.set(camera,{src,choice,at:new Date().toLocaleString('vi')})
       if(baselines.size>8){
         const oldest=baselines.keys().next().value
         armed.delete(oldest)
         baselines.delete(oldest)
       }
     }
     else baselines.delete(camera)
   }else{
     automatic.delete(turnKey(scope))
     pictures.set(key,next)
     if(pictures.size>8)pictures.delete(pictures.keys().next().value)
   }
 }
 if(!turn)return <><p>Chụp trước khi giao việc. Sau đó mở đúng prompt → Giao diện và chọn dùng ảnh mốc. Ảnh chỉ giữ trong bộ nhớ cửa sổ này.</p>
 <Capture title="Ảnh mốc" project={project} image={pair[0]} onImage={(src,choice)=>put(0,src,choice)}/>
 {pair[0]&&<b>Đã giữ ảnh mốc lúc {baselines.get(camera)?.at}.</b>}
 {provider==='codex'&&baselines.get(camera)?.choice&&<p><label><input type="checkbox" checked={armedNow} onChange={e=>{
   arm(e.target.checked)
   if(e.target.checked)armed.set(camera,{...baselines.get(camera),expires:Date.now()+30*60*1000})
   else armed.delete(camera)
 }}/> Tự chụp lại cửa sổ này khi lượt Codex kế tiếp trong phiên hoàn tất trong 30 phút. Giữ nguyên màn hình và bật tự tải lại.</label></p>}</>
 return <>
  {!pair[0]&&<h3>Chưa có ảnh trước khi sửa. Lần tới, chọn Ảnh mốc trong Chat trước khi gửi.</h3>}
  {automatic.has(turnKey(scope))&&!pictures.has(key)&&<p>{pair[1]?'Ảnh mốc và ảnh chụp khi lượt kết thúc. Hãy kiểm tra cửa sổ đã tải bản mới.':'Đã có ảnh mốc nhưng chưa lấy được ảnh sau. Chọn lại cửa sổ.'}</p>}
  <p>Chọn hai ảnh cùng màn hình và kích thước. Ảnh do bạn chọn, chỉ giữ trong bộ nhớ cho tối đa 8 lượt gần đây. Vùng đổi có thể gồm dữ liệu động.</p>
  {baselines.has(base)&&<button onClick={()=>put(0,baselines.get(base).src)}>Dùng ảnh mốc đã chụp · {baselines.get(base).at}</button>}
  <div className="audit-pair">{pair.map((src,i)=><Capture key={i} project={project} title={i?'Sau':'Trước'} image={src} onImage={value=>put(i,value)}/>)}</div>
  {pair.every(Boolean)&&<Delta key={pair.map(x=>x.length).join('-')} pair={pair}/>}
  {data.files?.some(f=>/\.html?$/i.test(f.path))&&<button onClick={async()=>{try{load(await window.pywebview.api.review_plan(scope,true))}catch{load({error:'Không dựng được HTML.'})}}}>Dựng HTML và kiểm tra bố cục</button>}
  {pages?.error&&<p role="alert">{pages.error}</p>}
  {pages?.files?.map(f=>f.error?<p key={f.path}>{f.path} · {f.error}</p>:<HtmlPair key={f.path} entry={f}/>)}
 </>
}


function Undo({scope,valid,previewPlan}){
 const [plan,set]=useState(previewPlan),[selected,choose]=useState([])
 const [confirm,ask]=useState(false),[busy,wait]=useState(false)
 const [result,done]=useState(null)
 async function preview(){
   wait(true);ask(false);choose([]);done(null)
   try{set(await window.pywebview.api.review_plan(scope,false))}
   catch{set({error:'Không tải được bản xem trước.'})}
   finally{wait(false)}
 }
 async function apply(){
   if(!valid()||!plan?.token||!confirm||!selected.length||busy)return
   wait(true)
   try{done(await window.pywebview.api.review_apply(scope,plan.token,selected))}
   catch{done({error:'Mất kết nối. Kiểm tra tệp trên đĩa trước khi thử lại.'})}
   finally{wait(false);ask(false);choose([]);set(null)}
 }
 return <>
  <h3>Đảo các đoạn sửa đã chọn</h3>
  <p>Chỉ đảo đoạn khớp duy nhất với nội dung hiện tại. Tệp có thể đã được sửa tiếp. Kiểm tra từng dòng trước khi ghi. Không thay đổi lịch sử, Git index hoặc tự chạy test.</p>
  {result?.count?<div className="audit-card"><strong>Đã hoàn tác nội dung {result.count} tệp. Giữ kiểu xuống dòng hiện tại. Hãy kiểm thử lại.</strong><p>Bản sao trước khi ghi</p><code>{result.backup}</code></div>:
   <button disabled={busy} onClick={preview}>{busy?'Đang xử lý…':plan?'Đọc lại tệp':'Xem trước thay đổi'}</button>}
  {(result?.error||plan?.error)&&<p role="alert">{result?.error||plan?.error}</p>}
  {plan?.files?.map(f=><section key={f.path} className="audit-card">
    <label><input type="checkbox" disabled={!!f.error||busy} checked={selected.includes(f.path)} onChange={e=>{
      choose(e.target.checked?[...selected,f.path]:selected.filter(n=>n!==f.path));ask(false)
    }}/> {f.path}</label>
    {f.warning&&<p className="audit-warn" role="alert">{f.warning}</p>}
    {f.error?<p className="audit-warn">{f.error}</p>:<pre>{f.diff.split('\n').map((line,i)=><span key={i} className={line.startsWith('+')?'positive':line.startsWith('-')?'negative':''}>{line+'\n'}</span>)}</pre>}
  </section>)}
  {plan?.token&&!!selected.length&&<div className="audit-actions">
    <label><input type="checkbox" disabled={busy} checked={confirm} onChange={e=>ask(e.target.checked)}/> Tôi đã xem diff và đồng ý ghi lên {selected.length} tệp</label>
    <button className="audit-danger" disabled={!confirm||busy} onClick={apply}>Sao lưu và hoàn tác</button>
  </div>}
 </>
}
import {behaviorSections} from './review-tools.mjs'

function Behavior({files,openFile}){
 const parts=React.useMemo(()=>behaviorSections(files),[files])
 const [pos,choose]=useState(0)
 const [all,expand]=useState(false)
 if(!files.length)return null
 if(!parts.length)return <p>Thiếu diff để so sánh hành vi trước và sau.</p>
 const part=parts[pos]
 const {rows,path,tips}=part
 const first=part.known?part.focus:rows.findIndex(r=>r.kind!=='same')
 const start=all?0:Math.max(0,first-2)
 const visible=all?rows:rows.slice(start,start+7)
 const labels={add:'+ Thêm',remove:'− Xóa',edit:'Sửa',same:'Giữ'}
 function cell(step,kind){
   if(!step)return <span aria-label="Không có bước"/>
   const {row,label,key}=step
   return <button type="button" title={row.code+' · Mở diff'} onClick={()=>openFile(path,kind==='same'?null:(row.sign+row.code).slice(0,220))}>
     {key?<><b>{label}</b><code>{row.code}</code></>:<code>{label}</code>}
   </button>
 }
 return <section className="audit-card behavior">
   <div className="audit-row"><strong>Hành vi thay đổi trong mã</strong>
     {parts.length>1&&<select aria-label="Chọn đoạn thay đổi" value={pos} onChange={e=>{choose(+e.target.value);expand(false)}}>
       {parts.map((p,i)=><option key={i} value={i}>{i+1}/{parts.length} · {p.path} · lần {p.edit} · {p.rows.find(r=>r.kind!=='same')?.right?.label?.slice(0,48)||'Xóa dòng'}</option>)}
     </select>}
   </div>
   <small>{path} · lần sửa {part.edit}{part.test?' · Mã kiểm thử':''}{part.partial?' · Diff rút gọn':''}</small>
   {part.observed&&<small className="audit-warn">Diff quan sát có thể gồm cả thay đổi đồng thời.</small>}
   <small>↓ Theo thứ tự dòng trong đoạn này. Các dòng sửa được ghép theo vị trí. Chưa có bằng chứng chạy gắn với từng bước.</small>
   <div className="behavior-grid"><strong>Trước ↓</strong><span/><strong>Sau ↓</strong>
    {visible.map(({left,right,kind},i)=><div className="behavior-pair" data-kind={kind} key={start+i}>
      {cell(left,kind)}<span>{labels[kind]}</span>{cell(right,kind)}
    </div>)}
   </div>
   {rows.length>7&&<button onClick={()=>expand(!all)}>{all?'Thu gọn quanh chỗ sửa':'Xem đủ '+rows.length+' hàng'}</button>}
   <strong>Ảnh hưởng có thể có và cách kiểm tra</strong>
   {tips.length?tips.map(([risk,check])=><div key={risk}><div className="audit-warn">{risk}</div><div>{check}</div></div>):
     <div>{part.test?'Đây là thay đổi kiểm thử. Chạy lại ca vừa sửa và kiểm tra điều kiện mong đợi.':'Chưa xác định được chức năng bị ảnh hưởng. Mở diff, tìm nơi dùng phần vừa sửa rồi thử cùng đầu vào trên hai phiên bản.'}</div>}
 </section>
}

function Report({scope,data,selection,openFile,select,markScope}){
 const [marks,set]=useState(null)
 const [plan,show]=useState(null)
 const [failed,warn]=useState(false)
 const rows=React.useMemo(()=>coverage(selection.text,data.files,data.runs),[selection,data])
 const outcome=reviewOutcome(data)
 const files=data.files||[]
 const otherErrors=(data.runs||[]).filter(r=>!r.test&&r.state==='failed').length
 const attempts=data.attempts?.length||0
 const api=window.pywebview.api
 useEffect(()=>{
   let active=true
   api.review_marks(markScope).then(r=>{
     if(active){if(r.error)warn(true);else set(r.marks||{})}
   }).catch(()=>{if(active)warn(true)})
   return ()=>{active=false}
 },[])
 const outstanding=rows.map((row,i)=>({...row,mark:marks?.[i]})).filter(row=>row.mark!=='yes')
 const gaps=outstanding.filter(row=>!row.linked&&!row.manual||row.mark==='no'||row.mark==='partial')
 const manual=outstanding.filter(row=>row.manual&&!gaps.includes(row))
 const related=outstanding.length-gaps.length-manual.length
 const observed=files.some(f=>f.edits.some(e=>e.source==='CodeBranch'))
 const verdict=data.status==='inProgress'?'Lượt đang chạy':data.status==='interrupted'?'Lượt đã dừng':data.status==='failed'?'Lượt báo lỗi':'Báo cáo lượt'
 const eligible=plan?.files?.filter(f=>!f.error).length
 return <>
  <section className="report-result" data-tone={outcome.tone}>
   <small>{verdict} · {files.length} tệp đã lưu</small>
   <h3>{outcome.text}</h3>
   {outcome.latest&&<small>{outcome.latest.label}{Number.isInteger(outcome.latest.code)&&' · Mã thoát '+outcome.latest.code}</small>}
   {outcome.previous>0&&<span>{outcome.previous} lần kiểm thử trước báo lỗi. Xem lịch sử lệnh để đối chiếu phạm vi.</span>}
   {data.editedAfterTest&&<span>Kết quả cũ chưa phản ánh lần sửa cuối.</span>}
   {!!otherErrors&&<div role="alert">{otherErrors} lệnh khác báo lỗi.</div>}
   {!!attempts&&<div>{attempts} thao tác sửa chưa xác nhận lưu.</div>}
  </section>
  <Behavior files={files} openFile={openFile}/>
  <section className="audit-card">
   <div className="audit-row"><strong>{failed?'Không tải được đánh giá':!marks?'Đang đọc đánh giá…':!rows.length?'Chưa tách được các yêu cầu':!outstanding.length?'Bạn đã xác nhận đủ '+rows.length+' ý':outstanding.length+' ý bạn chưa xác nhận'}</strong><button onClick={()=>select(0)}>Đối chiếu từng ý</button></div>
   {!!marks&&gaps.map((r,i)=><p key={i} className="audit-warn">{r.mark==='no'?'Còn thiếu':r.mark==='partial'?'Mới làm một phần':r.command?'Chưa ghi nhận lệnh':'Chưa tìm được dòng sửa phù hợp'} · {r.request}</p>)}
   {!!marks&&related>0&&<span>Tìm thấy mã hoặc lệnh liên quan cho {related} ý.</span>}
   {!!marks&&manual.length>0&&<details><summary>{manual.length} chỉ dẫn cần đối chiếu thủ công</summary>{manual.map((r,i)=><p key={i}>{r.request}</p>)}</details>}
   <small>Kết quả kiểm thử và đánh giá từng yêu cầu được ghi riêng.</small>
  </section>
  <section className="audit-card">
   <div className="audit-row"><strong>{files.length?'Chọn tệp để xem thay đổi':'Thay đổi trong lượt'}</strong>
    {!!files.length&&<button disabled={plan?.loading||data.status==='inProgress'} onClick={async()=>{
     show({loading:true})
     try{show(await api.review_plan(scope,false))}catch{show({error:'Không kiểm tra được tệp.'})}
    }}>{plan?.loading?'Đang kiểm tra…':'Kiểm tra hoàn tác'}</button>}
   </div>
   {!files.length&&<p>Chưa ghi nhận tệp đã lưu. Lệnh shell có thể thiếu diff.</p>}
   {files.map(f=>{
     const status=plan?.files?.find(p=>p.path===f.path)
     return <div key={f.path} className="report-file"><button onClick={()=>openFile(f.path)}>{f.path} ↗</button>
       <small>{status?(status.error||status.warning||'Có thể đảo đoạn sửa'):!f.edits.some(e=>e.diff)?'Thiếu diff':f.edits.some(e=>e.truncated)?'Diff rút gọn':f.edits.some(e=>e.source==='CodeBranch')?'Diff quan sát':f.edits.length+' lần sửa'}</small></div>
   })}
   {plan?.error&&<p role="alert">{plan.error}</p>}
   {!!eligible&&<button onClick={()=>select(2,plan)}>Xem trước hoàn tác · {eligible} tệp khả dụng</button>}
   {observed&&<small>CodeBranch so tệp trước và sau bước sửa. Có thể lẫn thay đổi đồng thời nên không tự hoàn tác các đoạn này.</small>}
   {!!files.length&&!observed&&<small>Kiểm tra hoàn tác chỉ đọc tệp. Bạn sẽ xem trước và xác nhận riêng khi muốn hoàn tác.</small>}
  </section>
  <section className="audit-card"><strong>Kiểm tra tiếp</strong>
    <p>{data.status==='inProgress'||outcome.tone==='live'?'Chờ lượt hiện tại kết thúc rồi xem lại báo cáo.':
      data.editedAfterTest?'Chạy lại kiểm thử trên bản đã lưu mới nhất.':outcome.tone==='bad'?'Xem lệnh báo lỗi trong bảng thay đổi và kiểm thử.':
      !outcome.latest?files.length?'Yêu cầu AI kiểm thử phần vừa sửa.':'Đọc lại phản hồi của AI trong Chat.':
      outcome.tone!=='good'?'Đối chiếu đầu ra của lệnh để biết test nào đạt, lỗi hoặc bị bỏ qua.':
      otherErrors?'Kiểm tra các lệnh khác báo lỗi trong lượt này.':
      outstanding.length?'Mở “Đối chiếu từng ý” rồi thử các bước bạn đã yêu cầu trong ứng dụng.':'Thử lại tính năng trong ứng dụng với cả dữ liệu hợp lệ và không hợp lệ.'}</p>
  </section>
 </>
}
function requirementScope(scope,text){
 return /(?:,|\bvà|\band)\s+(?:giữ nguyên|khôi phục|không (?:đổi|làm|thay)|keep|preserve)\s/i.test(text)
   ?[...scope.slice(0,4),scope[4]+'-split2']:scope
}
function SavedRun({history,close,index,prefix,selection}){
 const [page,setPage]=useState(history.page)
 const [focused,focus]=useState(null)
 const [data,setData]=useState(null)
 const [loading,wait]=useState(!!history.evidence)
 useEffect(()=>{
   let live=true
   history.evidence?.then(d=>{if(live){setData(d);wait(false)}})
   return ()=>{live=false}
 },[history])
 const frozen=history.frozenFiles
 const pages=frozen?{tests:'Lệnh và lỗi',files:'Tệp liên quan'}:{tests:'Lệnh và lỗi',timeline:'Dòng thời gian',files:'Tệp liên quan',logs:'Nhật ký'}
 const {items,show}=history
 const go=(view,event)=>{
   if(view!=='graph'){focus(event||null);setPage(view);return}
   close();show(view,event)
 }
 const tab=page==='compare'?0:page==='summary'?1:2
 const tabs=<ReviewTabs active={tab} choose={i=>go(['compare','summary','tests'][i])}/>
 const turn=data?.turn||history.record?.scope?.[2]
 return <><div className="saved-title"><b>{history.id?'Sơ đồ đã lưu':'Hoạt động hiện tại'} · {history.actor||'Chưa có hoạt động'}{history.id&&!frozen?' · #'+history.id.slice(-6):''}{turn?' · '+turn.slice(-8):''}</b>
   <button onClick={close}>Đóng ×</button></div>
   <Comparison active={tab===0} tabs={tabs} loading={loading} history={history} data={data||{}} record={history.record}/>
   {tab===2&&<div className="review-options">
     {Object.entries(pages).map(([id,label])=><button key={id} aria-pressed={page===id} onClick={()=>go(id)}>{label}</button>)}
     {show&&<button onClick={()=>go('graph')}>Xem sơ đồ</button>}
   </div>}
   {tab!==0&&<main key={page}>
     {page==='summary'?loading?<p role="status">Đang đối chiếu với phiên AI…</p>:
       <ResultMap {...{history,index,prefix,selection,go}} scope={data?.scope} markScope={data?.scope&&data.request?requirementScope(data.scope,data.request):null} data={data||(frozen?{files:frozen.map(path=>({path,edits:[]})),runs:[]}:undefined)}/>:
       frozen?<section className="audit-card">
         {page==='files'?<><strong>Tệp trong bản đối chiếu · {frozen.length}</strong>{frozen.map(path=><code key={path}>{path}</code>)}</>:
          loading?'Đang đối chiếu với phiên AI…':data?.runs?.length?data.runs.map((run,i)=><p key={i}>{run.label} · {testVerdict(run).text}</p>):'Chưa có nhật ký lệnh khớp với bản đối chiếu này.'}
       </section>:
       <SavedPage proof={data} loading={loading} key={page} errorsOnly={history.errorsOnly} page={page} items={items} go={go} focused={focused} downloadLog={history.downloadLog}/>}
   </main>}</>
}
function highlight(text,query){
 const str=String(text??''),key=query.trim().toLowerCase()
 if(!key)return str
 const lower=str.toLowerCase(),pieces=[]
 let at=0,next
 while((next=lower.indexOf(key,at))>=0){
   pieces.push(str.slice(at,next),<mark key={next}>{str.slice(next,next+key.length)}</mark>)
   at=next+key.length
 }
 return [...pieces,str.slice(at)]
}
function SessionCommands({proof}){
 const host=useRef()
 React.useLayoutEffect(()=>{
   const list=window.sessionCommands?.(proof)
   if(list)host.current.replaceChildren(list)
 },[proof])
 return <div className="session-command-list" ref={host}/>
}
function SavedPage({page,items,go,focused,downloadLog,errorsOnly,proof,loading}){
 const [query,search]=useState('')
 const [only,setOnly]=useState(page==='tests'&&!!errorsOnly)
 const [pos,move]=useState(0)
 const active=useRef()
 const info=e=>window.explainActivity(e)
 const logLine=e=>{
   const a=info(e)
   return [a.time,a.actor,a.heading,a.status,a.text].join(' · ')
 }
 const entries=chronological(items.filter(e=>!e.outside&&!e.runtime&&
   (page==='logs'?logLine(e).toLowerCase().includes(query.trim().toLowerCase()):page==='timeline'||(page==='files'?e.file:e.test||broken(e)||Number.isInteger(e.exit)||e.label==='Chạy lệnh'))))
 const errors=entries.filter(broken)
 const target=only?errors[pos]:focused
 React.useLayoutEffect(()=>{
   if(active.current){active.current.open=true;active.current.scrollIntoView({block:'nearest'})}
 },[target,only])
 const files=new Map()
 if(page==='files')for(const e of entries){
   if(!files.has(e.file))files.set(e.file,[])
   files.get(e.file).push(e)
 }
 const keys=new Map(items.map((e,i)=>[e,i]))
 const row=e=>{
   const a=info(e),exit=Number.isInteger(e.exit)
   const label=exit?(broken(e)?'Lỗi':'Lệnh xong')+' · mã thoát '+e.exit:a.status
   const delta=a.text?.match(/thêm (\d+) dòng và bỏ (\d+)/i)
   return <details className="saved-entry" key={keys.get(e)} ref={e===target?active:null} open={page==='logs'||undefined}>
     <summary><time>{Number.isFinite(eventStamp(e))?a.time:'Chưa rõ giờ'}</time><b>{highlight(a.heading,query)}</b>
       {delta&&<span className="line-delta">+{delta[1]} <i>−{delta[2]}</i></span>}
       <em data-kind={broken(e)?'bad':exit||e.saved||e.action?'good':'info'}>{highlight(label,query)}{exit&&query.trim()&&a.status.toLowerCase().includes(query.trim().toLowerCase())&&<> · {highlight(a.status,query)}</>}</em></summary>
     <p><strong>{highlight(a.actor,query)}</strong> · {highlight(a.text,query)}</p>
     {exit&&!e.testSummary&&<small>Chưa có kết quả từng bài kiểm thử.</small>}
     {page==='logs'&&<details><summary>Dòng gốc</summary><p>{highlight(logLine(e),query)}</p></details>}
     <button onClick={()=>go('graph',e)}>Xem trên sơ đồ thực thi <ChevronRight size={16}/></button>
   </details>
 }
 const commands=page==='tests'&&!!proof?.scope&&proof.runs?.length>0
 return <div className="turn-brief"><section className="brief-files">
   {page==='tests'&&loading&&<p role="status">Đang đối chiếu lệnh với phiên AI…</p>}
   {commands&&!only&&<SessionCommands proof={proof}/>}
   {commands&&<small className="local-hint">Bên dưới là các sự kiện cục bộ, gồm cả yêu cầu sửa tệp. Một lệnh có thể xuất hiện ở cả hai nguồn.</small>}
   <h3>{page==='files'?files.size+' tệp · '+entries.length+' hoạt động':({tests:'Sự kiện cục bộ · lệnh và lỗi',timeline:'Dòng thời gian · cũ → mới',logs:'Nhật ký'}[page]+' · '+entries.length)}</h3>
   {page==='tests'&&<div className="error-pager">
     <button aria-pressed={only} onClick={()=>{setOnly(!only);move(0)}}>{only?'Xem tất cả':'Chỉ lỗi'} · {errors.length} lỗi</button>
     {only&&errors.length>0&&<><button disabled={!pos} onClick={()=>move(pos-1)}>← Trước</button>
       <strong>{pos+1} / {errors.length}</strong><button disabled={pos+1>=errors.length} onClick={()=>move(pos+1)}>Sau →</button></>}
   </div>}
   {page==='logs'&&<div className="audit-row">
     <input type="search" aria-label="Tìm trong nhật ký" placeholder="Tìm trong nhật ký…" value={query} onChange={e=>search(e.target.value)}/>
     <button style={{width:'auto'}} onClick={()=>downloadLog(entries.map(logLine).join('\n'))}>Tải nhật ký</button>
   </div>}
   {only&&!target?<p>Không thấy lỗi trong phạm vi này.</p>:!entries.length?<p>{query?'Không tìm thấy dòng phù hợp.':'Chưa có dữ liệu cho mục này.'}</p>:
    page==='files'?[...files].map(([path,list])=><details key={path} className="file-events" open={list.includes(focused)||undefined}>
     <summary><b>{path.split(/[\\/]/).pop()}</b> · {list.length} hoạt động<small>{path}</small></summary>
     {list.map(row)}</details>):only?row(target):entries.map(row)}
 </section></div>
}
function CodePanel({content}){
 const host=useRef()
 React.useLayoutEffect(()=>{
   const parent=document.getElementById('prompt-changes')
   const node=host.current
   node.append(content)
   content.querySelector('.prompt-file[open]')?.scrollIntoView({block:'nearest'})
   return ()=>{if(content.parentNode===node)parent.append(content)}
 },[content])
 return <div className="brief-code" ref={host}/>
}
const labels=['Từng yêu cầu','Giao diện','Hoàn tác','Báo cáo','Kết quả',null,'Mã và lệnh']
let showing
export function closeAudit(){showing?.close()}
export function openAudit({selection,data={},tab=0,valid,openFile,history,content,showMap,index,prefix}){
 closeAudit()
 const dialog=document.createElement('dialog')
 dialog.className='cb-audit'
 dialog.setAttribute('aria-label','Đối chiếu theo prompt')
 document.body.append(dialog)
 showing=dialog
 const root=createRoot(dialog)
 const scope=[selection.project,selection.thread,selection.turn,selection.provider,data.revision]
 const close=()=>dialog.close()
 // Marks are indexed by clause. Keep the old file intact if the split changed.
 const markScope=requirementScope(scope,selection.text)
 const pair=pictures.get(JSON.stringify(scope))||automatic.get(turnKey(scope))
 const props={history,scope,markScope,selection,data,valid,content,index,prefix,hasPictures:!!pair?.every(Boolean)}
 const guard=setInterval(()=>{if(!valid())close()},400)
 const dismiss=()=>{
   close()
   if(selection.turn&&valid()&&!selection.mapOnly)window.dismissPromptPreview()
 }
 dialog.onclose=()=>{clearInterval(guard);root.unmount();dialog.remove();if(showing===dialog)showing=null}
 function Panel(){
   const [{active,previewPlan},setTab]=useState({active:tab})
   const select=(active,previewPlan)=>setTab({active,previewPlan})
   const View=[Checks,Visual,Undo,Report,ResultMap,SavedRun,CodePanel][active]
   const group=active===7?0:[4,0,1,3].includes(active)?1:2
   if(history)return <SavedRun {...{history,close,index,prefix,selection}}/>
   const tabs=selection.turn&&content&&<ReviewTabs active={group} choose={i=>select([7,4,6][i])}/>
   if(selection.turn)dialog.dataset.reviewTab=String(active)
   const reveal=(path,line)=>{
     if(!valid())return
     select(6)
     requestAnimationFrame(()=>{if(valid()&&dialog.open)openFile(path,line)})
   }
   return <><div className="saved-title"><b>{selection.turn?'Sơ đồ đã lưu':'Chụp trước khi AI sửa'} · {{claude:'Claude Code',codex:'Codex',antigravity:'Antigravity'}[selection.provider]||selection.provider}{selection.turn?' · '+selection.turn.slice(-8):''}</b>
     <button onClick={dismiss}>Đóng ×</button></div>
     {selection.turn&&<Comparison active={group===0} tabs={tabs} data={data}/>}
     {selection.turn&&group!==0&&<div className="review-options">
       {(group===1?[4,0,1,3]:[6,2]).map(i=><button disabled={i===2&&(!data.files?.length||data.status==='inProgress')} aria-pressed={active===i} key={i} onClick={()=>select(i)}>{i===4?'Tóm tắt':labels[i]}</button>)}
       {group===2&&selection.snapshot&&<button onClick={()=>{if(valid()){close();showMap()}}}>Xem sơ đồ</button>}
     </div>}
     {group!==0&&<main key={active}>
       {active===3&&selection.text&&<details className="report-request">
         <summary>Yêu cầu gốc<span> · {selection.text.trim().split('\n')[0]}</span></summary>
         <p>{selection.text}</p>
       </details>}
       <View {...props} tabs={tabs} openFile={reveal} close={close} previewPlan={previewPlan} select={select}/>
     </main>}</>
 }
 root.render(<Panel/>)
 if(selection.turn||history)dialog.classList.add('brief-workspace','saved-comparison')
 dialog.addEventListener('cancel',event=>{event.preventDefault();dismiss()})
 dialog.addEventListener('click',event=>{
   if(event.target!==dialog)return
   const r=dialog.getBoundingClientRect()
   if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dismiss()
 })
 dialog.showModal()
}
