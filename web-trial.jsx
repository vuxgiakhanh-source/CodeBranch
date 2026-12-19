import React,{useEffect,useRef,useState} from 'react'
import {ArrowLeft,Monitor,Smartphone,Play,Globe,RefreshCw} from 'lucide-react'
import './web-trial.css'
import {compareTrial,trialBaseline,pairLabel,pairGroups,pairDetail} from './web-comparison.mjs'

function WebRunSequence({trace}){
 const {events,replay,limited}=trace
 const requests=new Map(events.filter(e=>e.kind==='request').map(e=>[e.order,e]))
 const network=requests.size>0
 return <details className="web-run-sequence" open>
   <summary>{replay?'Tuần tự phát lại trong trình duyệt':'Tuần tự quan sát trong trình duyệt'}</summary>
   <p>{replay?'Phản hồi lấy từ bản phát lại. ':''}Chỉ hiện sự kiện quan sát được. Nhánh catch cần dấu ghi trong mã.</p>
   <div className="web-run-lanes" data-network={network||undefined}>
     <strong>Trang web</strong>{network&&<strong>HTTP</strong>}
     {events.map(event=>{
       const req=requests.get(event.request)
       const label=event.kind==='navigation'?'Đã mở '+event.path:
         event.kind==='request'?(event.resource==='document'?'Tải trang · ':'')+event.method+' '+event.path:
         event.kind==='response'?'HTTP '+event.status+' · '+(req?.resource==='document'?'tải trang · ':'')+req?.method+' '+req?.path:
         event.kind==='failed'?'Yêu cầu thất bại · '+req?.method+' '+req?.path:
         event.kind==='catch'?'Đã vào catch · '+event.label:'Ngoại lệ JavaScript chưa được bắt'
       return <div key={event.order} className="web-run-event" data-kind={event.kind}
         data-error={event.kind==='failed'||event.kind==='catch'||event.kind==='uncaught'||event.status>=400||undefined}>
         <span>{event.order}. {label}</span>
       </div>
     })}
   </div>
   {!events.length&&<p>Chưa ghi nhận lời gọi HTTP hoặc ngoại lệ trong lần thử này.</p>}
   {limited&&<p>Chỉ hiện 100 sự kiện đầu tiên.</p>}
 </details>
}

// Screenshots stay in memory, keyed to the exact prompt and revision.
const recent=new Map()
const baselines=new Map()
function keep(cache,id,value){
 cache.delete(id)
 cache.set(id,value)
 if(cache.size>5)cache.delete(cache.keys().next().value)
}
export const savedTrial=scope=>recent.get(JSON.stringify(scope))
function clearReports(project){
 for(const cache of [recent,baselines]){
   for(const key of cache.keys())if(JSON.parse(key)[0]===project)cache.delete(key)
 }
}

function SessionPanel({automatic,scope,initial,close,changed}){
 const api=window.pywebview.api
 const [status,update]=useState(null)
 const [url,setUrl]=useState('')
 const [backend,setBackend]=useState('')
 const [error,fail]=useState('')
 const [opt,setOpt]=useState(false)
 const plan=automatic&&status?.business
 const eligible=plan&&url.startsWith(plan.origin+'/')&&(backend||plan.origin)===plan.api
 const [pending,setPending]=useState(false)
 const attempt=useRef(null)
 const alive=useRef(true)
 useEffect(()=>{
   alive.current=true
   api.web_session(scope).then(result=>{
     if(!alive.current)return
     if(result.error){fail(result.error);return}
     update(result)
     const origin=result.session?.origin||initial||result.servers[0]||''
     setUrl(origin?origin+'/login':'')
     setBackend(result.session?.api||'')
   }).catch(()=>fail('Chưa đọc được thông tin phiên thử.'))
   return ()=>{
     alive.current=false
     if(attempt.current)api.web_session(scope,'finish',{attempt:attempt.current,accept:false}).catch(()=>{})
   }
 },[])
 async function finish(accept){
   try{
     const ok=await api.web_session(scope,'finish',{attempt:attempt.current,accept})
     if(!ok&&alive.current)fail('Đang mở Edge. Hãy đợi cửa sổ đăng nhập rồi thử lại.')
   }catch{fail('Không liên lạc được với trình duyệt thử.')}
 }
 async function submit(action){
   fail('');setPending(true)
   attempt.current=action==='login'?crypto.getRandomValues(new Uint32Array(4)).join('-'):null
   try{
     const business=action==='login'&&eligible&&opt?plan.stamp:null
     const result=await api.web_session(scope,action,{business,url,api:backend,attempt:attempt.current})
     if(!alive.current)return
     if(result.error){fail(result.error);return}
     clearReports(scope[0])
     changed(result.session,business?result.session.id:null)
   }catch{fail('Không thể mở phiên thử.')}
   finally{attempt.current=null;setPending(false)}
 }
 return <section className="web-session">
   <strong>{pending?'Đăng nhập trong cửa sổ Edge riêng':'Phiên thử của dự án'}</strong>
   {pending?<p>Dùng tài khoản thử. Khi đã vào được ứng dụng, quay lại đây và chọn “Dùng phiên này”. Giữ cửa sổ Edge mở cho tới khi xác nhận.</p>:<>
    <p><b>Chỉ dùng tài khoản thử · tối đa 1 giờ.</b> Khi đăng nhập, dữ liệu có thể được gửi tới các địa chỉ dưới đây.</p>
    {status?.session&&<small>Đã lưu phiên cho {status.session.origin} · Chưa xác minh quyền truy cập</small>}
    <label>Trang đăng nhập<input value={url} onChange={e=>{setOpt(false);setUrl(e.target.value)}} list="trial-login-urls" placeholder="http://localhost:5173/login"/></label>
    <datalist id="trial-login-urls">{status?.servers.map(s=><option key={s} value={s+'/login'}/>)}</datalist>
    <details open={!!status?.session?.api}><summary>Nâng cao · {backend?'Máy chủ riêng':'Máy chủ cùng địa chỉ'}</summary>
    <label>Máy chủ API nếu khác cổng<input value={backend} onChange={e=>{setOpt(false);setBackend(e.target.value)}} list="trial-api-urls" placeholder="Ví dụ http://localhost:8000"/></label>
    <datalist id="trial-api-urls">{status?.servers.map(s=><option key={s} value={s}/>)}</datalist>
    </details>
    <div className="web-route" aria-label="Đích đăng nhập và API"><b>{url||'Chọn trang đăng nhập'}</b> → <b>{backend||'Cùng máy chủ'}</b></div>
    {plan&&<div className="business-plan">
      <label><input type="checkbox" className="business-opt" disabled={!eligible} checked={opt&&!!eligible} onChange={e=>setOpt(e.target.checked)}/>
        Chạy một lần sau đăng nhập · {plan.name}</label>
      <small>{plan.writes.length?'Có ghi dữ liệu thử':'Chỉ đọc'} · {plan.origin}{plan.path} → {plan.api}</small>
      {!!plan.writes.length&&<details><summary>Quyền ghi của kịch bản</summary>{plan.writes.map(w=><div key={w}>{w}</div>)}</details>}
    </div>}
   </>}
   {error&&<span role="alert">{error}</span>}
   <div className="auto-controls">
    <button onClick={()=>pending?finish(false):close()}>Hủy</button>
    {!pending&&status?.session&&<button onClick={()=>submit('forget')}>Quên phiên</button>}
    <button className="web-start" disabled={!pending&&!url.trim()} onClick={()=>pending?finish(true):submit('login')}>{pending?'Dùng phiên này':'Mở Edge để đăng nhập'}</button>
   </div>
 </section>
}
const versionText={exact:'Khớp toàn tệp',patch:'Khớp đoạn sửa',different:'Khác lượt AI',unstable:'Mã thay đổi',unknown:'Chưa rõ'}
function WebVersion({version}){
 if(!version?.files.length)return <small>{version?.label||'Chưa xác nhận phiên bản web. Chỉ tính các bước đã thử.'}</small>
 return <details className="web-version">
   <summary>{version.label}</summary>
   <small>{version.state==='exact'?'Đã so mã SHA-256 của từng tệp web trong lượt.':'Đối chiếu lúc chạy. Khớp đoạn sửa chưa xác nhận toàn bộ phiên bản.'}</small>
   {version.files.map(f=><small key={f.path}><b>{f.path}</b><br/>Web · {versionText[f.web]}
     {f.build&&f.build!=='unknown'&&<><br/>Bản biên dịch máy chủ · {versionText[f.build]}</>}
     <br/>Trên đĩa · {versionText[f.disk]}</small>)}
 </details>
}
export function webStatus(rows,version){
 const bad=rows.filter(row=>row.issues.length).length
 if(rows[0]?.business){
   const row=rows[0]
   return {tone:bad?'bad':row.matched?'good':'warn',title:bad?'Lỗi khi thử nghiệp vụ':row.matched?'Đạt kịch bản nghiệp vụ':'Chưa rõ',sub:row.issues[0]||row.limits[0]||row.steps.length+' bước đạt'}
 }
 const [first]=pairGroups(rows)
 if(first){
   const titles={regression:'Có lỗi mới khi đối chiếu',existing:'Lỗi có ở cả hai bản',unknown:'Chưa đủ bằng chứng',stable:'Chưa thấy lỗi mới',recovered:'Có ca đã đạt lại'}
   return {tone:bad?'bad':first.id==='unknown'?'warn':'good',title:titles[first.id],
     sub:first.count+'/'+rows.length+' ca · '+first.label.toLowerCase()}
 }
 if(!bad&&['different','unstable'].includes(version?.state))return {tone:'warn',title:'Cần kiểm tra phiên bản',sub:version.label}
 const limited=rows.some(row=>row.limits.length||row.comparison==='unknown')
 return bad?{tone:'bad',title:'Phát hiện vấn đề',sub:bad+'/'+rows.length+' lượt có lỗi'}:
   limited?{tone:'warn',title:'Chưa rõ',sub:'Có bước bị giới hạn'}:
   {tone:'good',title:'Chưa thấy lỗi',sub:rows.length+' lượt đã kiểm tra'}
}

function Startup({hint,manual}){
 const [copied,setCopied]=useState(false)
 return <section className="startup-steps">
   <div className="web-route"><b>Dự án</b> → <b className="offline">Chưa bật web</b> → Trang thử</div>
   <ol>
     <li>{hint?<>Mở thư mục <strong>{hint.folder==='.'?'gốc dự án':hint.folder}</strong> trong dự án. Bấm chuột phải vào nền thư mục → <strong>Open in Terminal</strong>.</>:'Mở dự án và tìm hướng dẫn chạy web trong README. Chưa xác định được một lệnh duy nhất.'}</li>
     <li>{hint?<>Kiểm tra script trong <code>package.json</code>. Chỉ chạy với dự án tin cậy và dữ liệu thử.
       {!hint.installed&&<strong> Chưa thấy node_modules tại đây. Kiểm tra bước cài đặt trong README.</strong>}
       <div><code>{hint.command}</code><button onClick={async e=>{
         try{await navigator.clipboard.writeText(hint.command);setCopied(true)}
         catch{setCopied(false)}
       }}>{copied?'Đã sao chép':'Sao chép lệnh'}</button></div></>:'Bật máy chủ bằng cấu hình thử của dự án hoặc hỏi người quản lý dự án lấy địa chỉ trang thử.'}</li>
     <li>Giữ cửa sổ máy chủ mở. Khi thấy địa chỉ localhost, bấm <strong>Chạy lại</strong> ở trên hoặc nhập địa chỉ đó.</li>
   </ol>
   <button className="web-start" onClick={manual}>Nhập địa chỉ trang thử</button>
 </section>
}
function initialCase(rows=[]){
 const [first]=pairGroups(rows)
 return Math.max(0,rows.findIndex(row=>first?row.comparison===first.id:row.issues.length||row.limits.length))
}
export function WebTrial({scope,r,report,back,save,mode,manual}){
 const [hint,setHint]=useState(null)
 const automatic=mode==='auto'||(mode===true&&!!report?.cases)
 const paths=[...new Set(r.paths.filter(p=>/^\/[\w./~-]*$/.test(p)))]
 const [form,set]=useState(report?.form||{url:'http://localhost:3000'+(paths[0]||'/'),click:'',expected:'',other:paths[1]||'',related:''})
 const [busy,run]=useState(mode==='auto')
 const [error,fail]=useState('')
 const [active,show]=useState(()=>initialCase(report?.rows))
 const [filter,choose]=useState('')
 const [large,expand]=useState(null)
 const [login,configure]=useState(false)
 const [notice,notify]=useState('')
 const alive=useRef(true)
 useEffect(()=>{alive.current=true;return ()=>{alive.current=false}},[])
 const started=useRef(false)
 useEffect(()=>{
   if(mode==='auto'&&!started.current){started.current=true;start()}
 },[])
 const dirty=automatic!==!!report?.cases||JSON.stringify(form)!==JSON.stringify(report?.form)
 const rows=dirty?null:report.rows
 async function start(e,business=null){
   e?.preventDefault()
   run(true);fail('');notify(business?'Đang chạy kịch bản nghiệp vụ một lần…':'')
   try{
     const result=await window.pywebview.api.web_trial(scope,automatic?{automatic:true,business,screens:r.screens.slice(0,500)}:form)
     if(!alive.current)return
     if(result.error){setHint(result.startup||null);fail(result.error);return}
     const {origin,cases,session}=result
     const key=JSON.stringify([scope[0],scope.slice(1),session?.id||null,cases?[origin,cases]:form])
     const last=result.business?null:baselines.get(key)
     const rows=result.business||result.paired?result.rows:compareTrial(result.rows,last)
     if(!result.business)keep(baselines,key,trialBaseline(rows))
     const single=cases?.[0].steps?.every((s,i)=>s.kind==='expect'||(!i&&s.kind==='click'))&&cases[0].steps.length<=2
     const inputs=cases?{url:origin+cases[0].path,click:single?cases[0].click:'',expected:single?cases[0].expected:'',
       other:cases[1]?.path||'',related:cases[1]?.expected||''}:form
     set(inputs)
     const value={business:result.business,form:inputs,rows,last,origin,cases,session,version:result.version,pairNote:result.pairNote,time:new Date().toLocaleTimeString('vi-VN')}
     keep(recent,JSON.stringify(scope),value)
     save(value)
     choose('')
     show(initialCase(rows))
   }catch{fail('Không nhận được kết quả. Hãy mở lại bản nguồn mới.')}
   finally{run(false)}
 }
 const field=(name,label,hint,required=false)=><label>{label}<input value={form[name]} name={name} placeholder={hint} required={required}
   maxLength={name==='url'||name==='other'?300:120} list={name==='other'?'web-paths':undefined}
   onChange={e=>{set({...form,[name]:e.target.value});fail('')}}/></label>
 const groups=rows?pairGroups(rows):[]
 const selected=rows?.[active]
 const detail=selected&&pairDetail(selected)
 function selectGroup(id){
   choose(id)
   show(id?rows.findIndex(row=>row.comparison===id):initialCase(rows))
 }
 const selectedButton=useRef(null)
 useEffect(()=>{
   const button=selectedButton.current
   if(!button||busy||error)return
   const list=button.parentElement
   const bounds=list.getBoundingClientRect(),rect=button.getBoundingClientRect()
   if(rect.bottom>bounds.bottom)list.scrollTop+=rect.bottom-bounds.bottom+4
   else if(rect.top<bounds.top)list.scrollTop-=bounds.top-rect.top+4
 },[selected,busy,error,filter])
 const step=report?.cases?.[Math.floor(active/2)]
 const prior=selected?.before?selected.before.image:report?.last?.[active]?.image
 const preview=selected?.before&&selected.width<640
 const photo=(image,label)=><button type="button" className="web-shot" data-preview={preview||undefined} title="Phóng to ảnh" onClick={()=>expand({image,label})}>
   <img alt={label} src={'data:image/jpeg;base64,'+image}/><small>{label} · {preview?'Xem đầy đủ':'Phóng to'}</small>
 </button>
 return <div className="web-test">
   <div className="web-top"><button onClick={back}><ArrowLeft size={16}/>Sơ đồ</button><strong><Globe size={18}/>{automatic?'Kiểm tra AI vừa sửa':'Thử website'}</strong>
   <small>{!busy&&report?.session?'Lần thử dùng phiên riêng':'Dùng dữ liệu thử'}</small>
   {!login&&<button disabled={busy} onClick={()=>configure(true)}>{report?.session?'Quản lý phiên':'Đăng nhập thử'}</button>}</div>
   {login?<SessionPanel automatic={automatic} scope={scope} initial={report?.origin||(!automatic?form.url.match(/^http:\/\/[^/]+/)?.[0]:null)}
     close={()=>configure(false)} changed={(session,business)=>{
       save(null);configure(false);fail('')
       if(session&&automatic)start(null,business)
       else if(session&&form.url.match(/^http:\/\/[^/]+/)?.[0]===session.origin)start()
       else if(session){
         set({url:session.origin+'/',click:'',expected:'',other:'',related:''})
         notify('Đã đổi máy chủ. Chọn lại trang cần thử.')
       }
       else notify('Đã quên phiên thử và bỏ ảnh so sánh của dự án.')
     }}/>:<>
   {automatic?<div className="auto-controls">
     <span>{busy?'Đang phân tích và thử trên web local…':error?'Chưa rõ':report?.business?report.cases[0].reason:report?.cases?report.origin+' · '+report.cases.length+' trang · 2 kích thước':'Chưa có kết quả'}</span>
     <button disabled={busy} onClick={manual}>Thử website thủ công</button>
     <button disabled={busy} className="web-start" onClick={start}><RefreshCw size={15}/>{report?.business?'Kiểm tra chỉ đọc':'Chạy lại'}</button>
   </div>:<form onSubmit={start}>
    <fieldset disabled={busy}>
     {field('url','1 · Trang vừa sửa','http://localhost:3000/bai-tap',true)}
     {field('click','Bấm nút hoặc liên kết','Tên nút (có thể bỏ qua)')}
     {field('expected','Sau đó cần thấy','Nhập nguyên văn trên trang')}
     {field('other','2 · Trang liên quan','/lich-hoc (có thể bỏ qua)')}
     {field('related','Vẫn cần thấy','Nhập nguyên văn trên trang')}
     <datalist id="web-paths">{paths.map(p=><option key={p} value={p}/>)}</datalist>
     <button className="web-start">{busy?<RefreshCw size={16}/>:<Play size={16}/>}{busy?'Đang thử…':rows?'Chạy lại':'Chạy thử'}</button>
    </fieldset>
   </form>}
   {error||busy||!selected?<div className="web-empty" role="status">
     {automatic&&error&&/chưa tìm thấy web/i.test(error)?<Startup hint={hint} manual={manual}/>:<>
     <Monitor size={36}/>
     <b>{error||notice||(busy?(automatic?'Đang kiểm tra và đối chiếu hai bản…':'Đang mở từng trang ở hai kích thước…'):automatic?'Bấm Chạy lại để thử không đăng nhập':'Bật web local bằng dữ liệu thử rồi điền địa chỉ')}</b>
     <span>{busy?'Giữ bảng này mở để nhận kết quả.':automatic?'Chưa xác nhận được yêu cầu của lượt này.':'Chỉ chọn thao tác an toàn. Bỏ trống chữ cần thấy nếu chỉ muốn kiểm tra tải trang và tràn ngang.'}</span>
   </>}
   </div>:<>
   {groups.length>0&&<div className="pair-groups" role="group" aria-label="Lọc ca đối chiếu">
     {[{id:'',label:'Tất cả',count:rows.length},...groups].map(g=>
       <button key={g.id} data-tone={g.tone} aria-pressed={filter===g.id} onClick={()=>selectGroup(g.id)}>
        <b>{g.count}</b>{g.label}
       </button>)}
   </div>}
   <div className="web-proof">
     <div className="web-rows">
       <strong>{webStatus(filter?rows.filter(row=>row.comparison===filter):rows,report.version).title} · {report.time}</strong>
       <WebVersion version={report.version}/>
       {report.pairNote&&<small>Chưa đối chiếu được · {report.pairNote}</small>}
       {rows.map((row,i)=>{
         if(filter&&row.comparison!==filter)return null
         const Icon=row.width<640?Smartphone:Monitor
         const tone=groups.find(g=>g.id===row.comparison)?.tone
         return <button key={i} ref={i===active?selectedButton:null} aria-pressed={i===active} data-state={tone||(row.issues.length?'bad':row.limits.length?'warn':'good')} onClick={()=>show(i)}>
          <Icon size={19}/><span><b>{automatic?row.path:i<2?'Trang vừa sửa':'Trang liên quan'} · {row.width}px</b>
          <small>{row.newIssue?'Lần trước ổn · ':''}{pairLabel(row)||row.issues[0]||row.limits[0]||(row.business?row.steps.length+' bước đạt':row.interactions?row.interactions+' thao tác đạt':row.matched?'Đã thấy chữ mong đợi':'Chưa thấy lỗi')}</small></span>
         </button>
       })}
       {automatic&&!report.business&&report.cases.length===1&&<small>Chưa tìm thấy trang liên quan để thử.</small>}
     </div>
     <div className="web-photo">
       <b>{selected.path} · {selected.width}px</b>
       {groups.length>0&&<div className="pair-finding" data-tone={groups.find(g=>g.id===selected.comparison)?.tone}>
         <strong>{pairLabel(selected)}</strong>{detail&&detail!==pairLabel(selected)&&<span>{detail}</span>}
       </div>}
       {step&&<small>{active<2?'Trang chính':'Trang liên quan'} · {step.reason}
         {!selected.steps&&step.click&&' · Bấm “'+step.click+'”'}{!selected.steps&&step.expected&&' · Tìm nguyên văn “'+step.expected+'”'}</small>}
       {selected.steps?.length>1&&<details className="web-steps" key={active}>
         <summary>{selected.steps.filter(s=>s.state==='ok').length}/{selected.steps.length} bước đã xác nhận
           {selected.steps.some(s=>s.state==='error'||s.state==='blocked')&&' · Dừng ở bước '+(1+selected.steps.findIndex(s=>s.state==='error'||s.state==='blocked'))}
         </summary>
         <ol>{selected.steps.map((s,i)=>{
           const old=selected.before?.steps?.[i],names={ok:'Đạt',blocked:'Chưa rõ',error:'Lỗi',pending:'Chưa chạy'}
           return <li key={i} data-state={s.state}>{s.label} · {selected.before&&<>Trước {old?.label===s.label?names[old.state]:'—'} → Sau </>}<b>{names[s.state]}</b></li>
         })}</ol>
       </details>}
       {selected.webTrace&&<WebRunSequence key={active} trace={selected.webTrace}/>}
       <div className="web-pair">
        {prior&&photo(prior,selected.before?'Trước (dựng lại)':'Lần trước')}
        {selected.image&&photo(selected.image,selected.before?'Sau':'Lần này')}
       </div>
       {large&&<button className="web-large" autoFocus onClick={()=>expand(null)} onKeyDown={e=>{
         if(e.key==='Escape'){e.preventDefault();e.stopPropagation();expand(null)}
       }}><img alt={large.label} src={'data:image/jpeg;base64,'+large.image}/>{large.label} · Thu nhỏ ×</button>}
       {(!detail||selected.issues.length>0&&(selected.comparison==='unknown'||selected.steps?.some(s=>s.state==='error')))&&<span>{[...selected.issues.map(s=>s==='Tràn ngang'?s+' '+selected.overflow+'px':s),...selected.limits].join(' · ')||
         (selected.comparison==='unknown'&&(selected.before?.limits[0]||selected.before?.issues[0]||pairLabel(selected)))||
         (selected.business?'Đã đối chiếu các bước trong kịch bản':selected.interactions?selected.interactions+' thao tác đạt · Đã quay lại tab hoặc trang ban đầu':selected.matched?'Đã thấy “'+(step?.expected||(active<2?form.expected:form.related))+'”':'Chưa kiểm tra nội dung')}</span>}
     </div>
   </div></>}</>}
 </div>
}
