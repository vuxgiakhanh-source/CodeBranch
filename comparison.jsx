import {wordDiff} from './review-visual.mjs'
function CodeChange({row}){
 const pair=wordDiff(row.left?.code,row.right?.code)
 return pair.map((parts,i)=>(i?row.right:row.left)&&<pre key={i} className={i?'new-code':'old-code'}>
   <strong>{i?'+ Sau  ':'− Trước  '}</strong>{parts.map(([text,changed],k)=>changed?<mark key={k}>{text}</mark>:text)}
 </pre>)
}
import React,{useMemo,useState} from 'react'
import {comparisonRows} from './comparison.mjs'
import {historySummary,testVerdict} from './flow-work.mjs'
import {TurnTree} from './change-map.jsx'

export function ReviewTabs({active,choose}){
 return <nav className="review-tabs" aria-label="Đối chiếu lượt">
  {['Trước / Sau','Kết quả','Chi tiết kỹ thuật'].map((label,i)=>{

    return <button key={i} aria-pressed={i===active} onClick={()=>choose(i)}>{label}</button>
  })}
 </nav>
}

export function Comparison({data={},history,record,tabs,loading,active=true}){
 const rows=useMemo(()=>comparisonRows(data.files,history),[data.files,history])
 const [file,pick]=useState('')
 const [limit,more]=useState(8)
 const [open,expand]=useState(null)
 const visible=file?rows.filter(r=>r.path===file):rows
 const paths=[...new Set([...(data.files||[]).map(f=>f.path),...rows.map(r=>r.path)])]
 const checks=data.runs?.length?data.runs.filter(r=>r.test||r.state==='failed'||/^(TypeScript|ESLint)/.test(r.label)).slice(-3).reverse().map(r=>({
    label:r.label,...testVerdict(r)
 })):history?historySummary(history.items).tests.slice(0,3).map(t=>({...t,label:window.explainActivity(t.event).time+' · '+t.event.test})):[]
 if(record?.scope)return <>
   <section className="turn-tree compare-head">
    <section className="action-compare">
     <header><strong>Thay đổi trong lượt</strong>{tabs}
       {history?.frozenFiles&&!data.scope&&!loading&&!active&&<small>Chưa khớp lượt AI để thử website</small>}
     </header>
    </section>
   </section>
   {active&&<main><TurnTree scope={record.scope} saved={record.result}/></main>}
 </>
 const title=rows[0]?.left?.title||rows[0]?.right?.title
 const heading=title?.startsWith('Banner')?'Banner':paths.length?'Thay đổi trong lượt':'Hoạt động trong lượt'
 return <><section className="turn-tree compare-head">
  {!!paths.length&&<div className="change-nav"><select disabled={!active} aria-label="Lọc thay đổi theo tệp" value={file} onChange={e=>{pick(e.target.value);more(8);expand(null)}}>
    <option value="">Tất cả thay đổi · {paths.length} tệp</option>
    {paths.map(p=><option key={p} value={p}>{p}</option>)}
   </select></div>}
  <small>{loading?'Đang đối chiếu với phiên AI…':data.error|| (history&&!data.turn?'Bản ghi cục bộ':'Đối chiếu từ nhật ký phiên AI')} · {paths.length} tệp{active?' · Chỉ đọc':''}</small>
  <section className="action-compare">
   <header><strong>{heading}</strong>{tabs}<small>{active&&visible.length?'Bấm từng bước để xem mã':''}</small></header>
  </section></section>
  {active&&<main><section className="turn-tree action-compare">
   <div className="action-board compare-grid">
   <h4>Trước · Mã gốc</h4><h4>Sau · Thay đổi đã ghi</h4>
   {!visible.length&&<><p>Không có đoạn mã gốc để đối chiếu.</p><p>{paths.length?'Thiếu chi tiết chỉnh sửa trong bản ghi.':'Chưa ghi nhận thay đổi mã đã lưu.'}</p></>}
   {visible.slice(0,limit).map((row,i)=><React.Fragment key={i}>
    {i>0&&<><div className="action-down" aria-hidden="true">↓</div><div className="action-down" aria-hidden="true">↓</div></>}
    {['left','right'].map(side=>{
      const cell=row[side]
      return cell?<button key={side} className="action-node" data-state={row.kind} title={row.path} aria-expanded={open===i} onClick={()=>expand(open===i?null:i)}>
        <span><b>{cell.title}</b><small>{cell.detail}</small></span>
        <em>{{edit:'Sửa',add:'+ Thêm',remove:'− Bỏ'}[row.kind]}</em>
      </button>:<div key={side} className="compare-gap">{side==='left'?'Chưa có dòng này':'Đã bỏ dòng này'}</div>
    })}
    {open===i&&<div className="compare-proof">
      <b>{row.path} · Lần sửa {row.edit}</b>
      <CodeChange row={row}/>
      {row.partial&&<small>Đoạn mã đã bị cắt bớt.</small>}
      {row.observed&&<small>CodeBranch ghi nhận thay đổi tệp. Có thể lẫn chỉnh sửa đồng thời.</small>}
    </div>}
   </React.Fragment>)}
  </div>
  {visible.length>limit&&<button onClick={()=>more(limit+12)}>Xem thêm {Math.min(12,visible.length-limit)} thay đổi</button>}
  {visible.length>0&&<small>Đọc từ mã · Chưa xác nhận khi chạy. Các dòng ghép theo vị trí trong đoạn sửa. Mũi tên chỉ thứ tự đọc.</small>}
  {!visible.length&&checks.map(({label,text,tone},i)=><div className="compare-check" key={i}><b>{label}</b><span data-tone={tone}>{text}</span></div>)}
  </section></main>}
 </>
}
