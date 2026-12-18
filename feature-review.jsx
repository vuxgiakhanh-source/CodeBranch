import {BusinessReviewMap} from './business-review-map.jsx'
import React from 'react'
import {ChevronRight, Layers, FileCode2, AlertTriangle, ArrowRight} from 'lucide-react'
import {featureGroups} from './feature-review.mjs'
import {parseDiff} from './activity.mjs'
import {affectedByFile,shortFile} from './flow-work.mjs'

const pageSize=6
function Paged({items,render}){
 const [limit,set]=React.useState(pageSize)
 return <>{items.slice(0,limit).map(render)}
  {limit<items.length&&<button className="fr-more" onClick={()=>set(limit+pageSize)}>Xem thêm · còn {items.length-limit}</button>}
 </>
}

function Overview({groups,open,story,go}){
 const [query,search]=React.useState('')
 const found=groups.filter(g=>[g.title,...g.files.map(f=>f.path)].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
 const failed=story.tests.find(t=>t.result==='failed')
 const uncertain=groups.reduce((n,g)=>n+g.missing,0)
 return <>
   <div className="fr-heading"><h2>Những phần đã thay đổi</h2>
     <span>{groups.length} nhóm · {groups.reduce((n,g)=>n+g.files.length,0)} tệp đã lưu</span>
     {groups.length>pageSize&&<input aria-label="Tìm nhóm hoặc tệp" placeholder="Tìm nhóm hoặc tệp" value={query} onChange={e=>search(e.target.value)}/>}
   </div>
   {failed&&<button className="fr-alert" onClick={()=>go(1,failed.event)}><AlertTriangle size={17}/>
     <span><b>{failed.name.includes('lệnh ghép')?'Lệnh ghép báo lỗi. Chưa xác định kết quả từng kiểm thử.':'Có lệnh kiểm thử báo lỗi.'}</b> {failed.name}</span>
     <strong>Xem lệnh ↗</strong></button>}
   {!!uncertain&&<p>{uncertain} tệp thiếu nội dung thay đổi đầy đủ.</p>}
   <div className="fr-list">
   <Paged key={query} items={found} render={g=>{
     const top=g.steps[0]
     const detail=g.summary||(g.checks?g.checks+" thông báo lỗi trong mã":null)
     const callers=new Set(g.files.flatMap(f=>f.callers.map(c=>c.path)))
     const kinds=[...new Set(g.files.map(f=>f.kind))].join(', ')
     return <button className="fr-feature" key={g.title} onClick={()=>open(g.title)}>
       <span className="fr-symbol">{top?<Layers size={19}/>:<FileCode2 size={19}/>}</span>
       <span><b>{g.title}</b><small>{detail|| (g.title===kinds?'Xem thay đổi theo tệp':kinds)}</small></span>
       <span>{g.files.length} tệp{!!callers.size&&<small title="Theo chỉ mục mã hiện tại">{callers.size} tệp gọi tới</small>}</span><ChevronRight size={18}/>
     </button>
   }}/>
   </div>
   {!found.length&&<p>Không tìm thấy nhóm hoặc tệp.</p>}
   <small>Nhóm theo đường dẫn và tên tệp. Chọn một nhóm để xem các thay đổi đọc được từ mã.</small>
 </>
}

function Changes({group,open,story,screenName,onScreen,selection}){
 const links=new Map()
 for(const f of group.files)for(const item of affectedByFile(story,f.path))links.set(item.flow,{...item,file:f.path})
 const additions=group.steps.every(s=>!s.before)
 const first=group.steps[0]
 const warning=group.steps.find(s=>s.key==='warning'&&s.after)
 const duplicate=group.steps.some(s=>s.key==='warning'&&/học sinh.*chọn trùng/i.test(s.after||''))
 const tip=duplicate?'Trên dữ liệu thử, chọn cùng một học sinh hai lần. Kiểm tra cảnh báo và xác nhận khối lớp vẫn giữ nguyên.':
   first?.tip?.[1]||(warning&&'Dùng dữ liệu thử để kiểm tra trường hợp “'+warning.after+'” và đối chiếu thông báo.')
 return <>
   <div className="fr-heading"><h2>{group.title}</h2><span>{group.files.length} tệp</span></div>
   {!!(group.steps.length||group.files.some(f=>f.event.edits.some(e=>e.diagrams?.length)))&&<BusinessReviewMap group={group} open={open} selection={selection}/>}
   {group.steps.length>0?<details className="fr-links"><summary>Đối chiếu từng thay đổi ({group.steps.length})</summary>
     {additions?<p className="fr-note">Đoạn mã được thêm · Không có dòng cũ tương ứng để so sánh.</p>:<div className="fr-columns"><b>Trước</b><span/><b>Sau</b><span/></div>}
     <Paged items={group.steps} render={(step,i)=><button data-warning={step.key==="warning"} className={additions?"fr-single fr-step":"fr-columns fr-step"} key={i} onClick={()=>open(step)}>
       {additions?<b>{step.title}</b>:<><span className={step.before?'fr-old':'fr-empty'}>{step.before||'Không có dòng tương ứng'}</span>
       <ArrowRight size={15}/></>}<span className={step.after?'fr-new':'fr-empty'}>{!additions&&step.key==='warning'&&step.after?'Báo lỗi · ':''}{step.after||'Đã bỏ dòng này'}</span>
       <ChevronRight size={16}/>
     </button>}/>
   </details>:<p>Chưa đủ dữ liệu để diễn giải thay đổi hành vi. Chọn tệp để xem mã đã lưu.</p>}
   {group.missing>0&&<p>{group.missing} tệp thiếu diff đầy đủ. Các bước trên có thể chưa bao quát mọi thay đổi.</p>}
   {group.files.some(f=>f.event.edits.some(e=>e.source==="CodeBranch"))&&<p>Diff quan sát có thể lẫn thay đổi đồng thời.</p>}
   {tip&&<p><b>Gợi ý kiểm tra · </b>{tip}</p>}
   {!!links.size&&<details className="fr-links"><summary>{links.size} liên kết có thể bị ảnh hưởng theo mã hiện tại</summary>
    {[...links.values()].map(({flow,reason,file},i)=><button key={i} onClick={()=>onScreen(flow)}>{screenName(flow)} ↗ · {reason.toLowerCase()} {shortFile(file)}</button>)}
   </details>}
   <details className="fr-links" open={!group.steps.length}><summary>Xem mã theo tệp ({group.files.length})</summary>
   <Paged items={group.files} render={file=><button key={file.path} className="fr-file" onClick={()=>open({file,edit:0})}>{file.path}<ChevronRight size={15}/></button>}/></details>
 </>
}

function Evidence({selection,go,tree}){
 const {file,edit,at,end}=selection
 const [which,choose]=React.useState(edit)
 const [all,expand]=React.useState(false)
 const edits=file.event.edits,e=edits[which],rows=parseDiff(e.diff||'')
 const center=which===edit&&Number.isInteger(at)?at:Math.max(0,rows.findIndex(r=>['add','remove'].includes(r.kind)))
 const start=all?0:Math.max(0,center-5)
 const visible=all?rows:rows.slice(start,center+6)
 return <>
  <div className="fr-heading"><h2>{shortFile(file.path)}</h2>
   {edits.length>1&&<select value={which} aria-label="Lần sửa" onChange={ev=>{choose(+ev.target.value);expand(false)}}>
    {edits.map((_,i)=><option key={i} value={i}>Lần sửa {i+1}</option>)}
   </select>}
   <button onClick={()=>go(3,file.event)}>Mở mã nguồn ↗</button>
   {tree&&/\.[cm]?[jt]sx?$/i.test(file.path)&&<button onClick={tree}>Luồng xuyên tệp của lượt</button>}
  </div>
  <small>{file.path} · {e.name||'Diff của lượt'}{e.truncated?' · Đã rút gọn':''}{e.source==='CodeBranch'?' · Có thể lẫn thay đổi đồng thời':''}</small>
  {e.source==='CodeBranch'&&<p>Chưa thể quy riêng thay đổi này cho một tác nhân.</p>}
  {selection.title&&which===edit&&<p><b>{selection.title}</b> · {selection.after||selection.before}</p>}
  {!rows.length?<p>Thiếu diff của lần sửa này.</p>:<pre className="fr-code" tabIndex={0}>{visible.map((r,i)=>
   <div key={i} data-kind={r.kind} data-focus={start+i===center||which===edit&&start+i===end}>
    <span>{r.before||r.after}</span>{r.sign}{r.code}
   </div>)}</pre>}
  {rows.length>11&&<button className="fr-more" onClick={()=>expand(!all)}>{all?'Về dòng đã chọn':'Xem đủ '+rows.length+' dòng'}</button>}
 </>
}

export function FeatureReview({files,story,go,screenName,onScreen,technical,tree}){
 // The panel remounts on each review revision. Keep parsing independent of
 // refreshes of the current project index and the live activity feed.
 const groups=React.useMemo(()=>featureGroups(files),[files[0]?.event.review,files.length])
 const [title,choose]=React.useState(null)
 const [step,select]=React.useState(null)
 const group=groups.find(g=>g.title===title)
 const host=React.useRef(null)
 const selection=React.useRef(new Map())
 React.useLayoutEffect(()=>{host.current.scrollTop=0},[title,step])
 return <section className="feature-review">
  <div className="fr-nav"><button aria-current={!group} onClick={()=>{choose(null);select(null)}}>1 · Tổng quan</button>
   <ChevronRight size={14}/><button disabled={!group} aria-current={!!group&&!step} onClick={()=>select(null)}>2 · Luồng nghiệp vụ</button>
   <ChevronRight size={14}/><button disabled={!step} aria-current={!!step}>3 · Mã và bằng chứng</button>
   {tree&&files.some(f=>f.path.endsWith('.py'))&&files.some(f=>/\.[cm]?[jt]sx?$/.test(f.path))&&
    <button className="fr-stack" onClick={tree}>Giao diện → API → Dữ liệu</button>}
   <button className="fr-tech" onClick={technical}>Sơ đồ kỹ thuật</button>
  </div>
  <div className="fr-body" ref={host}>
   {!group?<Overview groups={groups} open={choose} story={story} go={go}/>:!step?
     <Changes group={group} open={select} {...{story,screenName,onScreen,selection}}/>:
     <Evidence selection={step} go={go} tree={tree}/>}
  </div>
 </section>
}
