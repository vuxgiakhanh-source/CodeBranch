import {SequenceMap} from './sequence-map.jsx'
import {PageMindMap} from './page-map.jsx'
import React,{useState,useEffect} from 'react'
import {flowKey,locateWork} from './flow-work.mjs'
import {GitBranch,UserRound,CloudDownload,Check,AlertTriangle,CodeXml,GitCommitHorizontal,ArrowRight} from 'lucide-react'
const fileName=p=>p.split('/').at(-1)
const title=f=>f.profile&&/StudentDashboard/.test(f.file)?'Tổng quan học sinh':({'/login':'Đăng nhập','/change-password':'Đổi mật khẩu'})[f.endpoint]||fileName(f.file)
function Diagram({f,hits,sequence}){
 const [pick,set]=useState('api')
 const [mode,switchTo]=useState(0)
 const [open,reveal]=useState(false)
 const [stepLabel,setStepLabel]=useState('')
 const canvas=React.useRef(null)
 const expose=()=>reveal(true)
 const keepSelectionVisible=()=>requestAnimationFrame(()=>{
   const viewport=canvas.current
   const button=viewport?.querySelector('[aria-pressed=true]')
   if(!button)return
   const bounds=viewport.getBoundingClientRect()
   const item=button.getBoundingClientRect()
   if(item.bottom>bounds.bottom-8)viewport.scrollTop+=item.bottom-bounds.bottom+8
 })
 const p=f.profile
 const fallback=f.onlyLog&&f.fallback
 const previous=f.priorError?'Chỉ ghi lỗi vào console':f.before?.code.includes('mock')?'Tên từ dữ liệu mẫu':f.before?.code
 const cards=[
 ['start',UserRound,f.mounted?'Mở trang':'Biểu mẫu',p?'Học sinh vào trang tổng quan':title(f),fileName(f.file)],
 [f.priorError||f.before?'before':'request',GitBranch,f.priorError||f.before?'Trước khi sửa':'Lời gọi',previous||f.fn,f.priorError||f.before?'Phiên bản trước · '+(f.changed?'HEAD':f.rev.slice(0,7)+'^'):fileName(f.request.file)],
 ['api',CloudDownload,'Yêu cầu',p?'Lấy hồ sơ cá nhân':f.fn,f.verb+' '+f.endpoint+(f.timeoutMs?' · Tối đa '+f.timeoutMs/1000+' giây':'')],
 ['ok',Check,'Thành công',p?'Hiện tên học sinh':/setSuccessMessage/.test(f.ok.code)?'Hiện thông báo thành công':/navigate\(/.test(f.ok.code)?'Chuyển trang': 'Xử lý kết quả',p?'Rút gọn họ tên trên lời chào':'Xem mã xử lý'],
 ['fail',AlertTriangle,'Có lỗi',f.retry?'Hiện nút “Thử lại”':f.onlyLog?'Chỉ ghi lỗi vào console':/setError\(/.test(f.fail.code)?'Báo lỗi trên biểu mẫu':'Xử lý ngoại lệ',f.retry?'Bấm để gửi lại yêu cầu':fallback?'Có thể vẫn hiện “'+fallback+'”':'Xem nhánh xử lý lỗi']
 ]
 const refs={http:[f.api],return:[f.signature,f.api],retry:[f.retry,f.retryButton],request:[f.request],start:[f.start],api:[f.request,f.api],ok:[f.ok,f.display,f.output],fail:[f.fail,f.retry,f.retryButton,fallback&&f.display],before:[f.priorError||f.before],output:[f.output,f.display]}
 f.parts?.forEach((part,i)=>{
   refs['part'+i]=[part.usage,part.source]
   for(const field of part.fields)refs['part'+i+'-'+field.key]=[part.usage,field.where]
 })
 const partIndex=/^part(\d+)/.exec(pick)?.[1]
 const part=partIndex==null?null:f.parts[Number(partIndex)]
 const selected=(refs[pick]||[]).filter(Boolean)
 const calls=part?.calls||selected.flatMap(r=>r.calls||[])
 const uniqueCalls=[...new Map(calls.map(call=>[call.file+'|'+call.line+'|'+call.code,call])).values()]
 const relatedFiles=[...new Set([
   ...selected.map(r=>r.file),part?.target,part?.source?.file,
   ...uniqueCalls.map(r=>r.file)
 ].filter(Boolean))]
 const badge=path=>{const w=hits.find(v=>v.path===path&&v.active)||hits.find(v=>v.path===path);return w&&<span className={'work-badge'+(w.active?' running':'')}>{w.e.agent} · {w.verb}</span>}
 const branches=f.edges.filter(edge=>edge.fresh||hits.some(w=>w.path===edge.target)&&edge.target!==f.api.file)
 const origin=f.changed?'Bản làm việc':f.rev.slice(0,7)
 const show=(key,label)=>{
   set(key)
   setStepLabel(label||cards.find(card=>card[0]===key)?.[3]||title(f))
   switchTo(0)
   expose()
   keepSelectionVisible()
 }
 return <>
 <div className="bm-canvas" ref={canvas} tabIndex={0} aria-label="Vùng sơ đồ"><div className="bm-scaled">
 {!sequence&&!f.parts?.length&&<div className="bm-title"><div><small><GitCommitHorizontal size={17}/> {origin} · Phân tích tĩnh · Chưa chạy thử</small><h2>{title(f)}</h2></div>
 {(f.priorError||f.before)&&<div className="bm-delta"><button onClick={()=>show('before')} aria-pressed={pick==='before'}><small>Trước khi sửa</small>{previous}</button><ArrowRight size={19}/><button onClick={()=>show(f.priorError?'fail':'output')} aria-pressed={pick===(f.priorError?'fail':'output')}><small>Sau khi sửa</small>{f.priorError?'Cho phép thử lại':p?'Tên từ hồ sơ cá nhân':f.output.code}</button></div>}</div>}

 {sequence?<SequenceMap flow={f} hits={hits} show={show} pick={pick}/>:f.parts?.length?<PageMindMap f={f} hits={hits} pick={pick} show={show}/>:<div className="bm-field">
 <svg className="bm-lines" viewBox="0 0 1000 300" preserveAspectRatio="none" aria-hidden="true">
 <path d="M228 76 C345 76 292 150 440 150" stroke="#7650e8"/><path d="M228 224 C345 224 292 150 440 150" stroke="#b39b7e" strokeDasharray="5 4"/><path d="M590 150 C700 150 620 76 750 76" stroke="#0b9981"/><path d="M590 150 C700 150 620 224 750 224" stroke="#e96748"/>
 {f.retry&&<g stroke="#6850c7" fill="none"><path d="M700 238 H545 Q495 238 495 208 V196" strokeDasharray="5 4"/><path d="M489 204 L495 196 L501 204"/></g>}
 </svg>
 {f.retry&&<span style={{position:'absolute',left:'54%',top:'81%',color:'#5a40b5',fontSize:12}}>Thử lại</span>}
 <span className="bm-edge">gọi →</span>
 {cards.map(([k,I,b,h,t])=><button key={k} className={'bm-node '+k+(hits.some(w=>w.active&&w.path===(k==='start'?f.file:k==='api'?f.api.file:null))?' ai-touch':'')} aria-pressed={pick===k} onClick={()=>show(k)}><small><I size={17}/>{b}</small><strong>{h}</strong><span>{t}</span>{k==='start'?badge(f.file):k==='api'?badge(f.api.file):null}</button>)}
 </div>}
 {branches.length>0&&<div className="work-links">{branches.map((l,i)=><button key={i} title={l.parent+' → '+l.target} onClick={()=>{setStepLabel(fileName(l.target));switchTo(1);expose()}}>{fileName(l.parent)} <small>import →</small> {fileName(l.target)} {l.fresh&&<b>Mới so với HEAD</b>}{badge(l.target)}</button>)}</div>}
 </div></div>
 <section className="bm-foot" aria-label="Chi tiết bước">
 <header className="bm-foot-head"><strong>{open?(stepLabel||title(f)):''}</strong><button className="mm-details" aria-expanded={open} onClick={()=>open?reveal(false):expose()}><CodeXml size={15}/>{open?'Đóng chi tiết':'Chi tiết'}</button></header>{open&&<div className="bm-foot-content"><div role="group" aria-label="Xem bằng chứng">{['Tham số và hàm','Phụ thuộc','Dữ liệu mẫu','Dòng mã'].map((t,i)=><button key={t} aria-pressed={mode===i} onClick={()=>switchTo(i)}>{t}</button>)}</div>
 {mode===0&&<div className="branch-info">
 <div><h3>Tham số truyền vào</h3>
 {part?.props?.length?<ul>{part.props.map(arg=><li key={arg.parameter}><code>{arg.parameter} = {arg.value}</code><small>{fileName(arg.file)} · dòng {arg.line}</small></li>)}</ul>:<p>Xem đối số theo từng lời gọi bên cạnh.</p>}
 </div>
 <div><h3>{part?'Hàm được gọi trong '+part.component:'Hàm được gọi tại bước này'}</h3>
 {uniqueCalls.length?<ul>{uniqueCalls.map(call=><li key={call.file+call.line+call.code}><code>{call.callee}({call.args.join(', ')})</code><small>{fileName(call.file)} · dòng {call.line}{call.definition&&' · khai báo dòng '+call.definition}</small></li>)}</ul>:<p>Không tìm thấy lời gọi trực tiếp trong phần mã này.</p>}
 {part?.definition&&<small>Thành phần {part.component} · {fileName(part.definition.file)} · dòng {part.definition.line}</small>}
 {pick==='api'&&f.signature&&<small>Khai báo · <code>{f.signature.code}</code> · dòng {f.signature.line}</small>}
 </div>
 <div><h3>Tệp liên quan</h3><ul>{relatedFiles.map(file=><li key={file} title={file}><code>{fileName(file)}</code></li>)}</ul></div>
 </div>}
 {mode===3&&<div className="bm-proof">{selected.map(r=><section key={r.file+r.line}><small><CodeXml size={16}/>{fileName(r.file)} · dòng {r.line} · {pick==='before'?(f.changed?'HEAD':f.rev.slice(0,7)+'^'):origin}</small><pre>{r.code}</pre></section>)}</div>}
 {mode===1&&<div className="bm-chain"><code>{f.file}</code> gọi <code>{f.fn}()</code> trong <code>{f.api.file}</code> → <code>{f.verb} {f.endpoint}</code><div className="work-deps">{f.edges.map((l,i)=><div key={i}>{l.parent} · {l.line} → {l.target} {l.fresh?'(mới)':''}</div>)}</div></div>}
 {mode===2&&<div className="bm-chain">{f.mocks.length?'Thuộc tính giao diện còn tham chiếu biến có tên mock':'Không thấy biến mock trong thuộc tính JSX đã phân tích.'}{f.mocks.map(m=><code key={m}>{m}</code>)}</div>}
 </div>}</section></>
}
const saved=new Map()
export function UnifiedMap({projectId,items,focus,prefix,go,children}){
 const [data,update]=useState(null)
 const [sequence,setSequence]=useState(false)
 const [previewFlow,setPreviewFlow]=useState(null)
 const [choice,select]=useState(saved.get(projectId)||'')
 useEffect(()=>{
   let active=true,timer,cursor
   async function scan(){
     try{
       const r=await window.pywebview.api.business_flows(projectId,cursor)
       if(!active)return
       if(!r.unchanged){cursor=r.version;update(r)}
     }catch{if(active)update({error:true})}
     if(active)timer=setTimeout(scan,cursor?3500:14000)
   }
   scan()
   return ()=>{active=false;clearTimeout(timer)}
 },[projectId])
 const flows=data?.flows||[]
 if(!flows.length)return children
 const {matches,candidates,work}=locateWork(flows,items,focus,prefix)
 const pinned=flows.findIndex(f=>flowKey(f)===choice)
 const i=pinned>=0?pinned:candidates.length===1?candidates[0]:0
 const f=flows[i],hits=matches[i],w=hits.find(hit=>hit.active)||hits[0]
 const live=hits.some(hit=>hit.active)
 const preview=!live&&previewFlow===flowKey(f)
 const diagramHits=preview?[{path:f.api.file,e:{agent:'Minh họa'},active:true,verb:'Đang đọc'},...hits]:hits
 const choose=v=>{saved.set(projectId,v);select(v)}
 return <div className="bm-shell unified-map">
 <div className="bm-head"><GitBranch size={18}/><select aria-label="Theo dõi chức năng" value={pinned>=0?choice:''} onChange={e=>choose(e.target.value)}>
 <option value="">Tự theo dõi · {title(f)}</option>
 {flows.map(v=><option key={flowKey(v)} value={flowKey(v)}>{title(v)} · {v.verb} {v.endpoint}</option>)}</select>
 <div className="seq-switch" role="group" aria-label="Kiểu sơ đồ">
  <button aria-pressed={!sequence} onClick={()=>setSequence(false)}>Tổng quan</button>
  <button aria-pressed={sequence} onClick={()=>setSequence(true)}>Tuần tự</button>
 </div>
 {w?<button className="work-focus" title={w.path} onClick={()=>go(1,w.e)}>{w.e.agent} · {w.verb} · {fileName(w.path)} ↗</button>:<span>{work.length?'Chưa khớp tệp với nhánh này':'Chưa ghi nhận AI trên nhánh này'}</span>}
 {candidates.length>1&&<small>Tệp dùng chung · {candidates.length} luồng</small>}</div>
 <div className="bm-activity-details">
 {hits.length>0&&<details className="work-list"><summary>Hoạt động trên tệp · {hits.length}</summary>{hits.map(({path,e,verb},k)=><button key={k} onClick={()=>go(e.action?3:1,e)}>{e.agent} · {verb} · {path} ↗</button>)}</details>}
 {!hits.length&&focus&&<details className="work-list"><summary>Hoạt động AI chưa gắn với sơ đồ này</summary>{children}</details>}
 {!live&&<button className="ai-preview" aria-pressed={preview} onClick={()=>setPreviewFlow(preview?null:flowKey(f))}>
   {preview?'Tắt minh họa':'Xem thử hiệu ứng'}
 </button>}
 </div>
 <Diagram key={flowKey(f)} f={f} hits={diagramHits} sequence={sequence}/>

 </div>
}
