import React,{useEffect,useLayoutEffect,useMemo,useState} from 'react'
import {ListChecks,FilePenLine,FlaskConical,Waypoints,ShieldQuestion,ShieldCheck,TriangleAlert,Clock,Check,X,ChevronLeft,ChevronRight,Scan,MessageSquarePlus} from 'lucide-react'
import {MindMap,useDiagramPan} from './page-map.jsx'
import {reviewFlows} from './business.jsx'
import {compact,requestLabel,decision,reviewChecks} from './review-checks.mjs'
import {WebTrial,savedTrial,webStatus} from './web-trial.jsx'
import {pairLabel} from './web-comparison.mjs'
import {Globe} from 'lucide-react'
import './result-map.css'

const colors={good:'#087b60',warn:'#ac530c',bad:'#bd2747',live:'#225bb8'}
const leaf=(id,title,detail,color)=>({id,label:compact(title,24),hint:title,detail:detail&&compact(detail,25),color})
const unique=names=>[...new Set(names)]
function mapTopics(r,d,marks,trials,history){
 const goals=r.requests.map((row,i)=>leaf('goal'+i,requestLabel(row.request),
   ({yes:'Bạn đã xác nhận',no:'Bạn báo còn thiếu',partial:'Mới làm một phần'})[marks[i]]||
   (row.manual?'Cần thử trực tiếp':row.linked?'Có thay đổi liên quan':'Chưa thấy bằng chứng'),
   marks[i]==='yes'?colors.good:marks[i]?colors.bad:row.linked?colors.live:colors.warn))
 const proof=[]
 if(r.errors)proof.push(leaf('error',r.errors+' thao tác lỗi','Xem nguyên nhân',colors.bad))
 if(r.tests)proof.push(leaf('tests',r.tests+' lệnh kiểm thử',r.stale?'Đã sửa sau khi thử':r.latest?.text||'Chưa rõ kết quả',colors[r.stale?'warn':r.latest?.tone]||colors.warn))
 else proof.push(leaf('tests','Chưa thấy kiểm thử','Cần kiểm tra thêm',colors.warn))
 const checks=unique(r.runs.filter(t=>!t.test&&/^(ESLint|TypeScript|npm run build|node --check)/.test(t.label)).map(t=>t.label.split(' · ')[0]))
 if(checks.length)proof.push(leaf('lint',checks.join(' · '),'Kiểm tra mã',colors.live))
 const risks=r.checks.map(({label},i)=>leaf('risk'+i,label,trials[i]==='yes'?'Bạn thử thấy ổn':trials[i]==='no'?'Bạn gặp lỗi':i<r.indirect?'Nơi dùng chung':'Nên thử lại',trials[i]==='yes'?colors.good:trials[i]==='no'?colors.bad:colors.warn))
 const limit=(items,id)=>items.length<=3?items:[...items.slice(0,2),leaf(id,'Còn '+(items.length-2)+' mục','Xem tiếp')]
 return [
   {id:'goals',label:goals.length?'Đúng yêu cầu?':'Hoạt động',Icon:ListChecks,color:colors.live,
    sub:goals.length?d.confirmed+'/'+goals.length+' ý đã xác nhận':r.steps+' thao tác',
    leaves:goals.length?limit(goals,'allGoals'):[leaf('source',history?'Dòng thời gian':'Yêu cầu gốc',history?'Xem các bước':'Chưa có nội dung')]},
   {id:'changes',label:'AI đã sửa gì?',Icon:FilePenLine,color:'#6542b0',sub:r.files.length+' tệp đã lưu',
    leaves:r.names.length?limit(r.names.map((name,i)=>leaf('edit'+i,name)),'allFiles'):[leaf('noFile','Chưa thấy thay đổi','Thiếu mã đã lưu')]},
   {id:'proof',label:'Kiểm tra',Icon:FlaskConical,color:r.problems?colors.bad:'#00766e',sub:r.stale?'Cần chạy lại':'Theo nhật ký',leaves:proof},
   {id:'risks',label:'Ảnh hưởng?',Icon:Waypoints,color:d.broken?colors.bad:colors.warn,
    sub:r.checks.length?d.tried+'/'+r.checks.length+' chỗ đã thử ổn':'Chưa đủ dữ liệu',
    leaves:risks.length?limit(risks,'moreRisks'):[leaf('unknown','Chưa rõ phạm vi','Cần thêm dữ liệu')]}
 ]
}

// Keep one branch in view on a laptop instead of shrinking every label to fit.
function BranchView({topics,d,show,pick}){
 const [branch,choose]=useState(null)
 const selected=topics.find(t=>t.id===branch)
 const list=selected?selected.leaves:topics
 const root=React.useRef(null)
 return <div className={'branch-view'+(selected?' expanded':'')} ref={root}>
   <div className="branch-origin">
     {selected?<button onClick={()=>choose(null)}>← Tất cả nhánh<strong>{selected.label}</strong><small>{selected.sub}</small></button>:
       <div><strong>{d.title}</strong><small>{d.sub}</small></div>}
   </div>
   <div className="branch-options">
     {list.map(row=>{
       const Icon=row.Icon||ChevronRight
       return <button key={row.id} style={{'--branch':row.color||selected?.color}} title={row.hint||row.label}
         aria-pressed={selected?pick===row.id:undefined} onClick={()=>{
           if(selected){show(row.id);return}
           choose(row.id)
           requestAnimationFrame(()=>root.current?.querySelector('.branch-options button')?.focus({preventScroll:true}))
         }}>
         <Icon size={18}/><span><strong>{row.label}</strong><small>{row.sub||row.detail}</small></span>
         {!selected&&<ChevronRight size={16}/>}
       </button>
     })}
   </div>
 </div>
}
function Diagram({topics,d,show,pick}){
 const {canvas,pan,startPan,moveView,resetView}=useDiagramPan('results')
 const [zoom,setZoom]=useState(1)
 const [compact,setCompact]=useState(false)
 useLayoutEffect(()=>{
   const observer=new ResizeObserver(([entry])=>setCompact(entry.contentRect.height<395||entry.contentRect.width<1070))
   observer.observe(canvas.current)
   return ()=>observer.disconnect()
 },[])
 function reset(){resetView();setZoom(1)}
 useLayoutEffect(()=>{
   const host=canvas.current
   if(compact)return
   function wheel(e){
     e.preventDefault()
     const next=Math.min(2.5,Math.max(.65,zoom*Math.exp(-e.deltaY*.0015)))
     const rect=host.getBoundingClientRect(),factor=next/zoom
     const adjust=(x,pos)=>pos+(x-pos)*(1-factor)
     moveView(adjust(e.clientX-rect.left-rect.width/2,pan.current.x),adjust(e.clientY-rect.top-rect.height/2,pan.current.y))
     setZoom(next)
   }
   host.addEventListener('wheel',wheel,{passive:false})
   return ()=>host.removeEventListener('wheel',wheel)
 },[zoom,compact])
 return <div ref={canvas} className="result-art" style={{'--zoom':zoom}} data-tone={d.tone} onPointerDown={startPan}>
   {compact?<BranchView {...{topics,d,show,pick}}/>:<><MindMap review topics={topics} title={d.title} rootDetail={d.sub} RootIcon={{good:ShieldCheck,bad:TriangleAlert,warn:ShieldQuestion,live:Clock}[d.tone]}
    show={id=>id==='start'?reset():show(id)} resetView={reset} pick={pick} caption="Kết quả"/>
   <button className="result-fit" onClick={reset} title="Căn lại sơ đồ" aria-label="Căn lại sơ đồ"><Scan size={17}/></button></>}
 </div>
}

// A check is a user observation, separate from AI command results and prompt approval.
export function ResultMap({data,selection,scope,markScope,history,index,prefix,select,go,hasPictures}){
 const [marks,approve]=useState({})
 const [trials,record]=useState({})
 const [at,choose]=useState(0)
 const [goal,inspect]=useState(false)
 const [ready,enable]=useState(false)
 const [note,notify]=useState('')
 const [busy,saving]=useState(false)
 const [key,setKey]=useState(null)
 const flows=useMemo(()=>reviewFlows(selection.project),[selection.project])
 const r=useMemo(()=>reviewChecks({data,history,text:selection.text||data?.request||'',index,prefix,flows}),[data,history,selection,index,prefix,flows])
 const api=window.pywebview?.api
 useEffect(()=>{
   let live=true
   if(markScope?.[4])api.review_marks(markScope).then(v=>{if(live&&!v.error){approve(v.marks||{});enable(true)}}).catch(()=>{})
   if(scope?.[4]&&r.checks.length)api.review_marks(scope,null,r.checks).then(result=>{
     if(live&&!result.error){setKey(scope);record(result.marks||{})}
     else if(live)notify('Chưa thể lưu đánh giá cho lượt này.')
   }).catch(()=>{if(live)notify('Không đọc được kết quả thử trước đây.')})
   return ()=>{live=false}
 },[r])
 const [web,openWeb]=useState(false)
 const [report,save]=useState(()=>savedTrial(scope))
 if(web)return <WebTrial key={web} {...{scope,r,report,save}} mode={web} manual={()=>openWeb('manual')} back={()=>openWeb(false)}/>
 let d=decision(r,marks,trials)
 const topics=mapTopics(r,d,marks,trials,history)
 if(history?.frozenFiles&&!r.requests.length){
   topics[0]={...topics[0],label:'Bản đã lưu',sub:'Chưa có yêu cầu gốc',
     leaves:[leaf('source','Xem Trước / Sau','Theo bản đối chiếu')]}
 }
 if(report){
   const status=webStatus(report.rows,report.version)
   topics[2].sub='Web · '+report.time
   if(!r.tests)topics[2].leaves=topics[2].leaves.filter(item=>item.id!=='tests')
   if(!r.tests&&d.sub==='Chưa thấy kiểm thử')d={...d,sub:'Chưa xác nhận yêu cầu'}
   topics[2].leaves.unshift(leaf('web',status.title,status.sub,colors[status.tone]))
   if(status.tone==='bad'){
     topics[2].color=colors.bad
     d={tone:'bad',title:'Web có vấn đề',sub:status.sub}
   }
 }
 const list=goal?r.requests:r.checks
 const check=list[at],values=goal?marks:trials
 const pick=check?(goal?'goal':'risk')+at:null
 if(at>=2&&list.length>3&&check){
   const branch=topics[goal?0:3]
   branch.leaves[2]=leaf(pick,goal?requestLabel(check.request):check.label,values[at]==='yes'?'Bạn đã xác nhận':values[at]==='no'?'Bạn báo lỗi':'Đang chọn')
 }
 const jump=(i,isGoal=goal)=>{inspect(isGoal);choose(i);notify('')}
 const commands=()=>history?go('tests'):select(6)
 function show(id){
   if(history?.frozenFiles&&!r.requests.length&&['source','goals'].includes(id))return go('compare')
   if(id==='web')return openWeb(true)
   if(id.startsWith('risk')||id==='moreRisks'){jump(id==='moreRisks'?2:Number(id.slice(4))||0,false);return}
   if(id.startsWith('goal')||id==='allGoals'||id==='source'){
     if(!r.requests.length)return history?go('timeline'):select(0)
     jump(id==='allGoals'?2:Number(id.slice(4))||0,true)
     return
   }
   if(['proof','error','tests','lint','unknown'].includes(id))return commands()
   history?go('compare'):select(7)
 }
 async function mark(value){
   if(!(goal?ready:key)||busy)return
   saving(true)
   try{
     const next={...values,[at]:values[at]===value?'':value}
     const result=goal?await api.review_marks(markScope,next):await api.review_marks(key,next,r.checks)
     if(result.error)throw Error()
     if(goal)approve(result.marks)
     else record(result.marks)
     notify('')
   }catch{notify('Chưa lưu được kết quả thử.')}
   finally{saving(false)}
 }
 function draft(){
   const webSteps=report?.rows.map((row,i)=>{
     const step=report.cases?.[Math.floor(i/2)]
     const click=step?step.click:i<2?report.form.click:''
     const expected=step?step.expected:i<2?report.form.expected:report.form.related
     const findings=[...row.issues.map(s=>s==='Tràn ngang'?s+' '+row.overflow+'px':s),...row.limits]
     if(row.steps)return ['- Web local '+row.path+' ('+row.width+'px)',
       row.steps.map((s,j)=>(j+1)+'. '+s.label+' ('+({ok:'đạt',blocked:'chưa rõ',error:'lỗi',pending:'chưa chạy'})[s.state]+')').join(' → '),
       pairLabel(row)||report.pairNote,findings.join(', '),report.version?.label||'chưa xác nhận phiên bản mã'].filter(Boolean).join(' · ')
     return ['- Web local '+row.path+' ('+row.width+'px)',click&&'bấm “'+click+'”',
       expected&&'tìm nguyên văn “'+expected+'”',findings.join(', ')||'chưa thấy lỗi',
       'chưa xác nhận phiên bản mã'].filter(Boolean).join(' · ')
   })||[]
   const task=['Kiểm tra lại lượt '+scope[2]+' bằng dữ liệu thử. Không sửa mã hoặc dữ liệu thật.',
     ...webSteps,
     ...r.requests.map((row,i)=>'- '+row.request+(marks[i]==='no'?' (còn thiếu)':'')),
     ...r.checks.map((c,i)=>'- '+c.label+(trials[i]==='no'?' (tôi gặp lỗi)':'')+' — '+c.action),
     'So sánh trước và sau, báo rõ lỗi mới, lỗi cũ, bằng chứng và phần chưa kiểm tra được.'].join('\n')
   notify(window.draftFlowQuestion(scope,task))
 }
 return <div className="result-map">
   <Diagram topics={topics} d={d} show={show} pick={pick}/>
   {check?<section className="trial">
     <div className="trial-page"><button aria-label="Chỗ trước" disabled={!at} onClick={()=>jump(at-1)}><ChevronLeft size={17}/></button>
       <span>{at+1} / {list.length}</span>
       <button aria-label="Chỗ tiếp theo" disabled={at+1>=list.length} onClick={()=>jump(at+1)}><ChevronRight size={17}/></button>
     </div>
     {goal?<div className="trial-task">
       <strong>{compact(check.request,115)}</strong>
       <span>{check.manual?'Thử lại thao tác cũ với cùng dữ liệu để so sánh.':check.linked?'Có thay đổi liên quan. Thử tính năng trước khi xác nhận.':'Chưa thấy bằng chứng cho yêu cầu này.'}</span>
     </div>:<div className="trial-task"><strong>Thử lại · {compact(check.label,55)}</strong><span>{check.action}</span><small>{compact(check.reason,100)}</small></div>}
     {(goal?ready:key)&&<div className="trial-mark">
       <button disabled={busy} aria-pressed={values[at]==='yes'} onClick={()=>mark('yes')}><Check size={16}/> {goal?'Đúng ý':'Thử ổn'}</button>
       <button disabled={busy} aria-pressed={values[at]==='no'} onClick={()=>mark('no')}><X size={16}/> {goal?'Còn thiếu':'Gặp lỗi'}</button>
     </div>}
   </section>:<section className="trial"><strong>{r.errors?'Có thao tác báo lỗi. Chưa biết ứng dụng có bị ảnh hưởng.':'Thiếu thay đổi mã để xác định phần bị ảnh hưởng.'}</strong><button onClick={commands}>Xem lệnh</button></section>}
   <div className="result-next"><small role="status">{note||(report?'Ảnh chụp web lúc '+report.time+' · '+(report.version?.label||'Chưa xác nhận phiên bản mã.'):r.indirect?'Dự đoán từ mã hiện tại. Cần thử để biết có lỗi.':r.visual&&!hasPictures&&!history?'Chưa có đủ hai ảnh để kiểm tra giao diện.':'Chỉ kết luận trong phạm vi đã thử.')}</small>
   {scope?.[4]&&<>
     <button className="auto-web" onClick={()=>openWeb('auto')} title="Đọc yêu cầu và diff, thử trên web local đang bật với dữ liệu thử"><FlaskConical size={16}/>Kiểm tra AI vừa sửa</button>
     <button className="open-web" onClick={()=>openWeb('manual')}><Globe size={16}/>Thử website</button>
   </>}
   {!history&&<button onClick={draft}><MessageSquarePlus size={16}/>Soạn yêu cầu kiểm tra</button>}</div>
 </div>
}
