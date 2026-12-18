import React from 'react'
import {FeatureReview} from './feature-review.jsx'
import {Sparkles,Monitor,Network,BookOpenText,Check,Clock,FlaskConical,LoaderCircle,PencilLine,X} from 'lucide-react'
import {MindMap,useDiagramPan} from './page-map.jsx'
import {affectedByFile,callChanges,changeStory,matchingDiffRows,shortFile,turnProgress} from './flow-work.mjs'
import {explainActivity} from './activity.mjs'
import {firstLine,useExchange,highlightSource,RecordedDiff} from './engineering.jsx'

import {changePages} from './review-tools.mjs'


const changeLabels={same:'Giữ',add:'+ Thêm',remove:'− Bỏ bước',edit:'Sửa'}
const changeColors={same:'#526580',add:'#087650',remove:'#b5263f',edit:'#245cc6'}

function compareTopics(page){
 return ['left','right'].map((side,i)=>{
   const leaves=[]
   page.rows.forEach((row,j)=>{
     const step=row[side]
     if(!step)return
     const number=page.start+j+1
     leaves.push({id:side+number,label:number+'. '+(step.label||'Dòng trống').slice(0,70),
       detail:changeLabels[row.kind]+(number===page.at+1?' · Đang xem':''),
       color:changeColors[row.kind],hint:step.row.code,prose:true})
   })
   return {id:side,label:i?'Sau':'Trước',Icon:i?PencilLine:BookOpenText,color:i?'#16796e':'#536480',
     sub:leaves.length?'Theo dòng mã':'Không có dòng',leaves}
 })
}

function CheckPanel({page,file,story,screenName,onScreen,go}){
 const {part,step,tips}=page
 const links=affectedByFile(story,file.path)
 const callers=file.callers.filter(c=>!links.some(l=>l.flow.file===c.path))
 return <section className="change-check" aria-label="Phạm vi cần kiểm tra">
   <div><b>{changeLabels[part.rows[page.at].kind]} · {step.label}</b>
     <button onClick={()=>go(3,file.event)}>Mở mã ↗</button></div>
   <small>Đoạn mã lưu trong lượt này · Ghép theo vị trí dòng · Chưa xác nhận đường chạy</small>
   {part.observed&&<p>Diff quan sát có thể lẫn thay đổi đồng thời.</p>}
   {part.partial&&<p>Diff đã rút gọn.</p>}
   {links.length+callers.length>0?<div><strong>Có thể ảnh hưởng theo mã hiện tại</strong>
     {links.map(({flow,reason},i)=><div key={i}><button onClick={()=>onScreen(flow)}>{screenName(flow)} ↗</button>
       {reason} <span title={file.path}>{shortFile(file.path)}</span></div>)}
     {callers.map(c=><div key={c.path}><button title={c.path} onClick={()=>go(3,c.event)}>{shortFile(c.path)} ↗</button>
       Có lời gọi tới {shortFile(file.path)}</div>)}
   </div>:<p>Chưa nối được tệp này với chức năng khác.</p>}
   {tips.length?tips.map(([risk,check])=><div key={risk}><p>{risk}</p><b>Thử ngay</b> · {check}</div>):
    <p>{part.test?'Chạy lại ca kiểm thử vừa sửa và xem điều kiện mong đợi.':'Thử cùng đầu vào trước và sau khi sửa. So sánh kết quả và thông báo lỗi.'}</p>}
 </section>
}



const stepIcons={reported:FlaskConical,done:Check,now:LoaderCircle,wait:Clock,bad:X}
// The request and how far it got, above the map.
function TurnStrip({replacements,items,story,progress,screenCount,go}){
 const first=replacements[0]
 const {running,latest,steps,verdict,previous,stopped,otherFailed}=progress
 const prompt=items[0]?.review
 const exchange=useExchange(prompt?null:items[0]?.task,running)
 const request=firstLine(prompt?.request||exchange?.request)
 const active=story.edited.find(f=>f.live)
 const working=running&&(active||latest?.state==='Đã gọi'||latest?.state==='Đang chạy')
 const label=active?'Đang sửa '+shortFile(active.path):latest?.test?'Đang kiểm thử':latest?explainActivity(latest).heading:''
 const saved=story.edited.filter(f=>f.status==='Đã lưu').length
 const tone=stopped?'warn':working?'live':verdict.tone
 const Icon={live:LoaderCircle,good:Check,bad:X,warn:Clock,info:FlaskConical}[tone]
 const headline=stopped?'Lượt đã dừng':working?label:verdict.text
 const detail=[saved?saved+' tệp đã lưu':'',screenCount?screenCount+' màn hình có thể đổi':'',
    previous?previous+' lần kiểm thử trước báo lỗi':'',otherFailed?'Có thao tác báo lỗi':''].filter(Boolean).join(' · ')
 return <header className="turn-strip glance" data-tone={tone}>
   <div className="glance-result" role="status" title={[headline,detail].filter(Boolean).join(' · ')}>
     <span><Icon size={16} strokeWidth={2.5}/></span>
     {working&&latest?<button type="button" onClick={()=>go(1,active?.event||latest)}>{headline}</button>:<strong>{headline}</strong>}
     <small>{first?<><b>{first.page}</b> · {first.before} → {first.after}<br/>Theo diff · Chưa xác nhận đường chạy{replacements.length>1?' · Xem thêm trong Tiến trình':''}</>:detail}</small>
   </div>
   <details name="business-diagram-menu"><summary>Tiến trình</summary><div>
    {request&&<p>{request}</p>}
    {first&&<><p>{detail}</p>{replacements.map(({page,before,after,file},i)=><p key={i}>
      <button type="button" title={file.path} onClick={()=>go(3,file.event)}>{page} · {before} → {after}</button>
    </p>)}</>}
    <ol aria-label="Tiến trình của lượt">{steps.map(({id,label,state,text})=>{
     const Step=stepIcons[state]
     return <li key={id} data-state={state}><span className="turn-dot">{Step&&<Step size={13} strokeWidth={3}/>}</span><strong>{label}</strong>{text&&<small>{text}</small>}</li>
    })}</ol></div></details>
 </header>
}

function SourcePreview({file,items,index,prefix,projectId,onClose,onOpen}){
 const dialog=React.useRef(null)
 const [preview,setPreview]=React.useState(undefined)
 const [turnDiffs,setTurnDiffs]=React.useState([])
 const lines=React.useMemo(()=>preview?.text.split(/\r?\n/)||[],[preview])
 const event=file.event
 const observed=event?.file===file.path||prefix+event?.file===file.path
 const {run,task,agent}=event||{}
 const source=/^Codex(?:$|[ ·›])/.test(agent||'')?'codex':
   /^Claude Code(?:$|[ ·›])/.test(agent||'')?'claude':
   /^Antigravity(?:$|[ ·›])/.test(agent||'')?'antigravity':null
 React.useEffect(()=>{
   if(!run||!task||!source||event.outside||event.ambiguous)return
   let current=true
   setTurnDiffs([])
   window.pywebview?.api?.history_evidence(projectId,run,task,source)?.then(data=>{
     if(!current||data?.run!==run||data?.turn!==task||data.scope?.[0]!==projectId||data.scope?.[3]!==source)return
     const edits=data.files?.find(entry=>entry.path===file.path)?.edits||[]
     setTurnDiffs(edits.filter(edit=>edit.diff))
   }).catch(()=>{})
   return ()=>{current=false}
 },[projectId,run,task,source,event.outside,event.ambiguous,file.path])
 const symbol=observed&&(event.fn||event.name)||shortFile(file.path).replace(/\.[^.]+$/,'')
 const candidates=(index?.rows||[]).filter(row=>(row[0]===file.path||prefix+row[0]===file.path)&&row[1]===symbol)
 const indexed=candidates.length===1?candidates[0][2]:null
 const recorded=observed&&Number.isInteger(event.line)&&event.line>0?event.line:null
 const location=file.location
 const line=location?.line||recorded||indexed
 const diffs=React.useMemo(()=>{
   const recorded=[event,...items].filter(e=>e?.diff&&!e.outside&&!e.ambiguous&&
     (e===event||run&&task&&e.run===run&&e.task===task&&e.agent===agent)&&
     (e.file===file.path||prefix+e.file===file.path))
   return [...new Map([...recorded,...turnDiffs].map(e=>[e.diff,e])).values()]
 },[event,items,file.path,prefix,run,task,agent,turnDiffs])
 const changed=React.useMemo(()=>new Set(diffs.flatMap(e=>[...matchingDiffRows(lines,e.diff)])),[diffs,lines])
 const firstChanged=changed.size?Math.min(...changed):null
 React.useEffect(()=>{
   if(preview&&(firstChanged||line))dialog.current?.querySelector(location?.line?'.source-location':firstChanged?'.diff-source':'.selected-source')?.scrollIntoView({block:'center'})
 },[preview,firstChanged,line,location])
 React.useEffect(()=>{
   const node=dialog.current
   node.showModal()
   let current=true
   const request=window.pywebview?.api?.source_document(projectId,file.path)
   Promise.resolve(request).then(data=>{if(current)setPreview(data||null)})
     .catch(()=>{if(current)setPreview(null)})
   return ()=>{current=false;node.close()}
 },[file.path,projectId])
 return <dialog ref={dialog} className="cb-audit source-peek" aria-label={file.path}
   onCancel={event=>{event.preventDefault();onClose()}}
   onClick={event=>{if(event.target===event.currentTarget)onClose()}}>
   <section>
     <header><strong>{file.path}</strong><button onClick={onClose} autoFocus>Đóng</button></header>
     <p>Mã hiện tại trong dự án{location?.label&&line<=lines.length?' · '+location.label+' · dòng '+line:
       changed.size?' · '+changed.size+' dòng thêm hoặc sửa khớp diff':
       line&&line<=lines.length?' · '+(recorded?'Vị trí ghi nhận':'Khai báo '+symbol)+' · dòng '+line:
       preview?' · Chưa xác định được dòng liên quan':''}</p>
     {!!diffs.length&&<details open={!!preview&&!changed.size}><summary>Xem diff đã ghi của lượt</summary>
       {diffs.map((edit,i)=><RecordedDiff key={i} event={edit}/>)}</details>}
     {preview?<><pre className="full-source-code" tabIndex={0}>{lines.map((text,i)=>
       <span key={i} className={[
         changed.has(i+1)&&'diff-source',
         i+1===line&&(location?.line?'selected-source source-location':!changed.size?'selected-source':'')
       ].filter(Boolean).join(' ')}><span aria-hidden="true">{i+1}</span>
         <code dangerouslySetInnerHTML={{__html:highlightSource(text,file.path)}}/></span>)}</pre>
       {preview.truncated&&<p>Hiển thị 64 KiB đầu tệp.</p>}</>:
       <p>{preview===undefined?'Đang đọc tệp…':'Không mở được bản xem trước.'}</p>}
     <button onClick={onOpen}>Mở tab Mã nguồn ↗</button>
   </section>
 </dialog>
}

const turnFolds=new Map()

function TurnMindMap({resetView,story,go,screenName,items,index,prefix,projectId}){
 const [picked,pick]=React.useState(null)
 const foldKey=JSON.stringify([projectId,items[0]?.run,items[0]?.task])
 const {edited,seen,tests,review,screens,apis}=story
 const failures=items.filter(e=>!e.ambiguous&&!e.outside&&(e.failed||e.exit>0))
 const active=edited.filter(f=>f.live)
 const saved=edited.filter(f=>f.status==='Đã lưu')
 const left=[],right=[],actions=new Map()
 const add=(side,id,label,sub,Icon,color,rows,open)=>{
   const leaves=rows.map((row,i)=>{
     const key=id+':'+(row.path||row.id||i)
     actions.set(key,()=>open(row,key))
     return {...row,id:key}
   })
   side.push({id,label,sub,Icon,color,leaves})
 }
 const fileNode=f=>({...f,label:shortFile(f.path),hint:f.path,detail:f.kind})
 const openFile=(f,id)=>pick({file:f,id})
 const openSource=f=>go(3,f.location?{file:f.path,line:f.location.line,staticOnly:true}:
   f.event.patchFiles?.includes(f.path)&&f.event.file!==f.path?{...f.event,file:f.path}:f.event)
 if(edited.length)add(left,'edited','Thay đổi',edited.length+' tệp',PencilLine,'#7844ce',
   edited.slice().sort((a,b)=>Number(b.live)-Number(a.live)).map(f=>({...fileNode(f),
     edited:f.status==='Đã lưu',detail:f.live?f.kind+' · đang sửa':f.status==='Đã lưu'?f.kind:
       f.status==='Yêu cầu sửa'?'Chưa xác nhận lưu':f.status,
     hint:f.path+' · '+f.status})),openFile)
 if(seen.length)add(left,'seen','Được nhắc tới',seen.length+' tệp',BookOpenText,'#44659a',seen.map(fileNode),openFile)
 if(review.length)add(left,'review','Có thể ảnh hưởng',review.length+' tệp',Network,'#ba5616',
   review.map(f=>({...fileNode(f),detail:'Dùng '+f.uses.map(shortFile).join(', ')})),openFile)
 const pages=[...new Map(screens.map(f=>[f.javafx?f.file:f.route,f])).values()]
 const screenNode=f=>({label:screenName(f)||f.route||f.endpoint||'API',detail:f.file&&shortFile(f.file),hint:f.file,flow:f})
 if(pages.length)add(right,'screens','Màn hình có thể đổi',pages.length+' màn hình',Monitor,'#14776f',
   pages.map(screenNode),(node,id)=>{
     const flow=node.flow
     if(!flow.file)return
     const evidence=[...edited,...seen].find(file=>file.path===flow.file)
     openFile(evidence||{path:flow.file,event:{file:flow.file,fn:flow.fn,staticOnly:true}},id)
   })
 if(apis.length)add(right,'apis','API liên quan',apis.length+' tuyến',Network,'#2764ba',
   apis.map(flow=>{
     const call=flow.api||flow.request
     const path=call?.file||flow.file
     const location=call?.file===path&&Number.isInteger(call.line)&&call.line>0?
       {line:call.line,label:flow.api?'Lời gọi HTTP':'Nơi gọi API'}:null
     return {...screenNode(flow),path,location,detail:shortFile(path)+(location?' · dòng '+location.line:''),hint:path}
   }),(node,id)=>{
     if(!node.path)return
     const evidence=[...edited,...seen].find(file=>file.path===node.path)
     openFile({path:node.path,location:node.location,
       event:evidence?.event||{file:node.path,fn:node.flow.fn,staticOnly:true}},id)
   })
 add(right,'tests','Kiểm thử',tests.length?tests.length+' lệnh':'Chưa thấy kiểm thử',FlaskConical,'#aa6308',
   tests.map(t=>({label:t.name,detail:t.result==='failed'?'Báo lỗi':t.name.includes('lệnh ghép')?'Chưa rõ từng kết quả':t.event.testSummary||t.event.state,event:t.event})),n=>go(1,n.event))
 if(failures.length)add(right,'errors','Báo lỗi',failures.length+' thao tác',X,'#b52a46',
   failures.map(e=>({label:explainActivity(e).heading,detail:explainActivity(e).time,event:e})),n=>go(1,n.event))
 const title=active.length?'Đang sửa '+active.length+' tệp':edited.length?'Thay đổi trong lượt':tests.length?'Kiểm thử trong lượt':'Hoạt động AI'
 const detail=pages.length?'Có thể đổi '+pages.length+' màn hình':saved.length?saved.length+' tệp đã lưu':edited.length?'Chưa xác nhận lưu':'Chưa thấy tệp đã lưu'
 return <><MindMap pick={picked?.id} title={title} rootDetail={detail} RootIcon={Sparkles} wide foldOnTopic
   topics={[...left,...right]} splitAt={left.length} resetView={resetView}
   startFolded={turnFolds.get(foldKey)??['review',...(edited.length?['seen']:[])]}
   onFold={fold=>{turnFolds.set(foldKey,fold);if(turnFolds.size>50)turnFolds.delete(turnFolds.keys().next().value)}}
   show={id=>id==='start'?resetView():actions.get(id)?.()}/>
   {picked&&<SourcePreview key={picked.id} file={picked.file} items={items} index={index} prefix={prefix} projectId={projectId}
     onClose={()=>pick(null)} onOpen={()=>{openSource(picked.file);pick(null)}}/>}</>
}

export function ChangeMap(props){
 const prompt=props.items[0]?.review
 const [mode,choose]=React.useState('overview')
 if(!prompt||mode!=='guided')return <TechnicalMap {...props} initial={mode}
   back={prompt?.scope&&props.items.some(e=>e.edits?.length)?()=>choose('guided'):null}/>
 return <GuidedMap {...props} choose={choose}/>
}

function GuidedMap(props){
 const {flows,items,index,prefix,writes,go,screenName,onScreen,choose}=props
 const prompt=items[0].review
 const story=changeStory(flows,items,index,prefix,writes)
 const files=story.edited.filter(f=>f.event.review?.key===prompt.key&&f.event.edits?.length&&f.status==='Đã lưu')
 if(!files.length)return <TechnicalMap {...props}/>
 const progress=turnProgress(items,story)
 return <>
  <TurnStrip replacements={[]} items={items} story={story} progress={progress} screenCount={new Set(story.screens.map(f=>f.javafx?f.file:f.route)).size} go={go}/>
  <FeatureReview key={JSON.stringify(prompt.scope||prompt.key)} {...{files,story,go,screenName,onScreen}} technical={()=>choose('diff')} tree={prompt.scope?()=>choose('tree'):null}/>
 </>
}

function TechnicalMap({initial,back,projectId,flows,items,index,prefix,writes,screenName,onScreen,go}){
 const {canvas,panned,startPan,resetView}=useDiagramPan('changes')
 const story=changeStory(flows,items,index,prefix,writes)
 const {edited,seen,screens,apis,functions,review,tests,codeChanged}=story
 const prompt=items[0]?.review
 const files=edited.filter(f=>prompt&&f.event.review?.key===prompt.key&&f.event.edits?.length)
 const pages=React.useMemo(()=>changePages(files.map(f=>({path:f.path,edits:f.event.edits}))),[items,prefix])
 const [choice,setChoice]=React.useState(initial||null)
 const idOf=p=>JSON.stringify([p.part.path,p.part.edit,p.step.row.before,p.step.row.after,p.at,p.step.row.code])
 const pos=choice==='diff'&&pages.length?0:choice===null?(pages[0]?.known?0:-1):pages.findIndex(p=>idOf(p)===choice)
 const whole=choice==='tree'
 const page=pages[pos]
 const file=page&&files.find(f=>f.path===page.part.path)
 const select=i=>{resetView();setChoice(i<0?'overview':idOf(pages[i]))}
 const topics=page&&compareTopics(page)
 const screenCount=new Set(screens.map(f=>f.javafx?f.file:f.route)).size
 const progress=turnProgress(items,story)
 const replacements=edited.flatMap(file=>file.kind==='Kiểm thử'?[]:callChanges(file.event).map(pair=>({...pair,file,page:shortFile(file.path)})))
 return <><TurnStrip replacements={replacements} items={items} story={story} progress={progress} screenCount={screenCount} go={go}/>{(back||!!pages.length)&&<div className="change-nav">
   {back&&<button onClick={back}>Theo chức năng</button>}
   <button aria-pressed={!page&&!whole} onClick={()=>select(-1)}>Tổng quan</button>
   {!!pages.length&&<button onClick={()=>window.showPromptResults?.('compare')}>Trước / Sau</button>}
   {!!pages.length&&<button aria-pressed={!!page} onClick={()=>select(0)}>Dòng mã</button>}
   {prompt?.scope&&<button className='whole-flow' aria-pressed={whole} onClick={()=>{resetView();setChoice('tree')}}>Luồng xuyên tệp</button>}
   {page&&<>
     <select aria-label="Đến thay đổi" value={pos} onChange={e=>select(+e.target.value)}>
       {pages.map((p,i)=><option key={i} value={i}>{i+1}/{pages.length} · {changeLabels[p.part.rows[p.at].kind]} · {p.step.label.slice(0,65)} · {p.part.path} · lần {p.part.edit}</option>)}
     </select>
     <button disabled={!pos} aria-label="Thay đổi trước" onClick={()=>select(pos-1)}>←</button>
     <button disabled={pos===pages.length-1} aria-label="Thay đổi sau" onClick={()=>select(pos+1)}>→</button>
   </>}
 </div>}
<div className="bm-canvas change-map" ref={canvas} tabIndex={0} aria-label="Sơ đồ AI đang sửa gì" onPointerDown={startPan}>
   <div className="bm-scaled">{whole?<TurnTree key={JSON.stringify(prompt.scope)} scope={prompt.scope}/>:page?<MindMap key={pos} topics={topics} splitAt={1} wide foldOnTopic title={changeLabels[page.part.rows[page.at].kind]+" · "+(page.step.key?page.step.label:"Dòng mã").slice(0,36)} rootDetail={shortFile(file.path)} caption="Đoạn diff · Ghép theo vị trí · Chưa xác nhận chạy" show={()=>go(3,file.event)} resetView={resetView}/>:<TurnMindMap {...{resetView,story,go,screenName,items,index,prefix,projectId}}/>}</div>
 </div>{page&&<CheckPanel {...{page,file,story,screenName,onScreen,go}}/>}{panned&&<button className="mm-details project-map-reset" onClick={resetView}>Căn lại sơ đồ</button>}</>
}

const states={edit:'Sửa',remove:'Bỏ hàm',add:'Thêm hàm',same:'Giữ',unknown:'Chưa nối'}
function label(row){
 if(row.api)return row.api
 if(row.tables?.length)return row.tables.join(' · ')
 if(row.file.endsWith('.py'))return row.code
 const s=row.code||''
 const wrap=/^\{ return (["'])([^"']{1,12})\1\s*\+\s*\w+\([^()]*\)\s*\+\s*(["'])([^"']{1,12})\3\s*;?\s*\}$/.exec(s)
 if(wrap)return 'Đặt kết quả trong dấu '+wrap[2]+'…'+wrap[4]
 const suffix=/^\{ return [\w$]+\([^()]*\)\s*\+\s*["']([^"']{1,32})["']\s*;?\s*\}$/.exec(s)
 if(suffix)return 'Thêm “'+suffix[1]+'” sau kết quả'
 if(/^\{ return String\(/.test(s))return 'Chuyển kết quả thành văn bản'
 if(/^\{ return <\w/.test(s))return 'Hiển thị giao diện'
 if(/^\{ return [\w$]+\([^()]*\)\s*;?\s*\}$/.test(s))return 'Trả kết quả của hàm được gọi'
 return ''
}

function FunctionContext({node,declarations}){
 const [selected,select]=React.useState(node.id)
 const chain=[...node.parents,node]
 const next=node.children
 const focus=[...chain,...next].find(n=>n.id===selected)||node
 const {row}=focus
 const code=declarations[row.sourceId]
 function chip(n){
   return <button type="button" key={n.id} aria-pressed={focus===n}
     title={n.row.file+' · dòng '+n.row.line} onClick={()=>select(n.id)}>{n.row.name}</button>
 }
 return <section className="call-context">
   <div className="call-chain">{chain.map((n,i)=><React.Fragment key={n.id}>{i>0&&<span>→</span>}{chip(n)}</React.Fragment>)}</div>
   {!!next.length&&<div className="call-next"><span>{node.row.name} gọi</span>{next.map(chip)}</div>}
   <small>{row.file} · dòng {row.sourceLine||row.line}</small>
   {code!=null?<pre tabIndex={0} aria-label={'Mã hàm '+row.name}><code dangerouslySetInnerHTML={{__html:highlightSource(code,row.file)}}/></pre>:
    <small>Chưa xác định duy nhất hàm đích. Dòng trên là nơi gọi.</small>}
 </section>
}

function FunctionNode({node,declarations}){
 const {row}=node
 const [expanded,set]=React.useState(false)
 const text=label(row)
 return <details data-kind={row.edge||row.kind} onToggle={e=>set(e.currentTarget.open)}>
   <summary title={row.file}>
     <span>{row.edge==='add'?'Thêm lời gọi':row.edge==='remove'?'Bỏ lời gọi':states[row.kind]}</span> <b>{row.name}</b>
     {text&&<div>{text}</div>}
     <small>{row.file.split('/').at(-1)} · dòng {row.line}{row.cycle?' · Gọi lại hàm cha':''}{row.nested?' · Có hàm lồng chưa phân tích':''}</small>
     {row.recorded&&<small>Đã ghi nhận gọi hàm đúng phiên bản</small>}
   </summary>
   {expanded&&<FunctionContext node={node} declarations={declarations}/>}
 </details>
}

function Branch({rows,only,declarations}){
 if(!rows.length)return <p>Không tìm thấy hàm gốc ở bản này.</p>
 const stack=[],roots=[]
 for(const [id,row] of rows.entries()){
   const node={id,row,children:[],parents:stack.slice(0,row.depth)}
   if(row.depth)stack[row.depth-1].children.push(node)
   else roots.push(node)
   stack[row.depth]=node
 }
 function render(node){
   const {row,children}=node
   const sub=children.map(render).filter(Boolean)
   if(only&&!row.edge&&!sub.length&&['unknown','same'].includes(row.kind))return null
   return <li key={node.id}>
     <FunctionNode node={node} declarations={declarations}/>
     {!!sub.length&&<ul>{sub}</ul>}
   </li>
 }
 const content=roots.map(render).filter(Boolean)
 return content.length?<ul>{content}</ul>:<p>Không có hàm thay đổi ở nhánh này.</p>
}

const resources={materials:'tài liệu',students:'học sinh',classes:'lớp học',grades:'điểm',exams:'bài thi',users:'người dùng',orders:'đơn hàng',products:'sản phẩm',promotion:'chuyển khối'}
function action(api){
 const [verb,url]=api.split(' ')
 const parts=url.split('/').filter(s=>s&&s!=='{}')
 const noun=parts.reverse().map(s=>resources[s]).find(Boolean)||parts[0]||url
 if(parts[0]==='promotion')return verb==='GET'?'Xem trước chuyển khối':'Yêu cầu chuyển khối'
 if(parts[0]==='content'&&verb==='GET')return 'Tải nội dung '+noun
 const op={GET:'Xem',POST:'Gửi',PUT:'Cập nhật',PATCH:'Cập nhật',DELETE:'Xóa'}[verb]||verb
 return op+' '+noun
}

function operation(row,route){
 const name=row.name.split('.').at(-1)
 const noun=route.split('/').reverse().map(k=>resources[k]).find(Boolean)
 if(row.tables?.length)return row.tables.map(t=>{
   const [op,table]=t.split(' · ')
   const label=({grade_materials:'tài liệu theo khối',...resources})[table]
   return label?op+' '+label:t
 }).join(' · ')
 if(row.code)return row.code
 if(name==='preview')return 'Chuẩn bị bản xem trước'
 if(name==='transaction')return 'Mở giao dịch dữ liệu'
 if(noun){
   const verb={list:'Lấy danh sách',get:'Tìm',update:'Cập nhật',delete:'Xóa',upload:'Tải lên',open:'Mở'}[name.split('_')[0]]
   if(verb)return verb+' '+noun
 }
 return row.name
}

// Each displayed arrow is a parent edge. Sibling calls stay in the full tree.
function routeBranch(rows){
 const stack=[],branches=[]
 for(const row of rows){
   stack.length=row.depth
   stack.push(row)
   if(row.kind!=='unknown'&&stack.some(r=>r.api))branches.push([...stack])
 }
 const rank=chain=>chain.some(r=>r.tables?.some(t=>!t.startsWith('Đọc')))?2:chain.some(r=>r.tables?.length)?1:0
 return branches.sort((a,b)=>rank(b)-rank(a)||(rank(a)?a.length-b.length:b.length-a.length))[0]||rows.slice(0,1)
}

function RouteColumn({chain,other,result,api,side}){
 const [at,select]=React.useState(-1)
 const handler=chain.find(r=>r.api)
 const route=handler?.api||api
 return <div className="route-column">
   {chain.map((row,i)=>{
     const code=result.declarations[row.sourceId]
     const match=other.find(r=>r.file===row.file&&r.name===row.name)
     const old=match&&result.declarations[match.sourceId]
     const lines=old?.split('\n').map(line=>line.trim())
     const delta=old&&old!==code&&code.split('\n').map(line=>line.trim()).find(line=>
       line&&!lines.includes(line)&&!/^("""|'''|#|\/\/|\/\*)/.test(line)&&!['{','}'].includes(line))
     const data=row.tables?.length>0
     const kind=row.edge||row.kind
     const layer=!i?'Giao diện':row.api?'FastAPI':data?'Dữ liệu':'Xử lý'
     const title=!i?(handler?action(route):'Hàm phía giao diện'):row.api?'Tiếp nhận yêu cầu':operation(row,route)
     return <React.Fragment key={i}>
       {i>0&&<div className="route-arrow">↓ {row.api||''}</div>}
       <button className="route-node" data-state={kind} aria-expanded={at===i} onClick={()=>select(i===at?-1:i)}>
         <span>{layer}</span><div><b>{title}</b><small>{row.file.split('/').at(-1)} · {row.name}{data?' · '+row.tables.map(t=>t.split(' · ')[1]).join(', '):''}</small>
           {delta&&<code>{delta.slice(0,90)}{delta.length>90?'…':''}</code>}
           {row.recorded&&<small>Đã ghi nhận gọi hàm đúng phiên bản</small>}</div>
         <em>{!result.changed.includes(row.file)?'Tham chiếu':({add:'+ Thêm',remove:'− Bỏ',edit:'Sửa',same:'Giữ'})[kind]}</em>
       </button>
       {at===i&&<section className="call-context"><small>{side} · {row.file} · dòng {row.sourceLine}</small>
         <pre tabIndex={0}><code dangerouslySetInnerHTML={{__html:highlightSource(code,row.file)}}/></pre></section>}
     </React.Fragment>
   })}
   {!handler&&<p className="route-gap">Chưa nối được đến hàm xử lý API ở bản này.</p>}
 </div>
}

function RouteView({path,result,scope}){
 const [notice,setNotice]=React.useState('')
 const before=routeBranch(path.before),after=routeBranch(path.after)
 const added=!before.length,removed=!after.length
 const read=path.api.startsWith('GET ')
 function ask(){
   const refs=chain=>chain.map(r=>[r.file+':'+r.line,r.name,r.api,...r.tables].filter(Boolean).join(' · ')).join('\n')||'Chưa có hàm trong bản đối chiếu'
   const prompt='Giải thích cho người mới luồng '+path.api+' ở lượt '+scope[2]+'. Chỉ đọc, không sửa hay chạy lệnh. Đối chiếu trước/sau, dẫn tệp và dòng cho từng bước, chỉ rõ ảnh hưởng và cách kiểm tra. Phân biệt mã hiện tại với diff đã lưu, không suy diễn kết quả chạy.\nTrước\n'+refs(before)+'\nSau\n'+refs(after)
   setNotice(window.draftFlowQuestion(scope,prompt))
 }
 return <section className="route-view">
   <div className="route-head">
     <b>Trước · {added?'Chưa có hàm gọi này':before.find(r=>r.api)?.api||'Chưa nối được API'}</b>
     <span>→</span>
     <b>Sau · {removed?'Đã bỏ hàm gọi':after.find(r=>r.api)?.api||'Chưa nối được API'}</b>
   </div>
   <div className="route-columns">
     {!!before.length&&<RouteColumn chain={before} other={after} result={result} api={path.api} side="Trước"/>}
     {!!after.length&&<RouteColumn chain={after} other={before} result={result} api={path.api} side="Sau"/>}
   </div>
   <div className="route-note">Một nhánh từ mã · Bấm từng bước để xem hàm. Tệp tham chiếu và đăng ký tuyến ngoài diff dùng mã hiện tại. Chưa xác nhận đường chạy.</div>
   <div className="route-test"><b>Thử trên dữ liệu mẫu</b> · {read?'Mở lại màn hình, đổi bộ lọc nếu có và đối chiếu dữ liệu trả về.':'Kiểm tra khi gửi dữ liệu hợp lệ và khi bị từ chối. Tải lại để đối chiếu dữ liệu đã lưu.'}</div>
   {!result.frozen&&<div className="route-note"><button className="route-ask" onClick={ask}>Soạn câu hỏi cho AI</button> <span role="status">{notice}</span></div>}
 </section>
}

function ActionSource({step,result}){
 const [inside,show]=React.useState(false)
 const ref=inside?step.implementation:step
 const code=result.declarations[ref.sourceId]
 const lines=code.split('\n'),target=ref.line-ref.sourceLine
 const [all,expand]=React.useState(false)
 const from=all?0:Math.max(0,target-3)
 return <section className="call-context">
   <small>{ref.file} · dòng {ref.line}</small>
   <pre tabIndex={0}>{lines.slice(from,all?undefined:target+6).map((line,i)=>
     <code key={from+i} data-focus={from+i===target} dangerouslySetInnerHTML={{__html:highlightSource(line||' ',ref.file)}}/>)}</pre>
   {lines.length>6&&<button onClick={()=>expand(!all)}>{all?'Thu gọn':'Xem cả hàm'}</button>}
   {step.implementation&&<button onClick={()=>{show(!inside);expand(false)}}>{inside?'Nơi gọi':'Mở hàm được gọi'}</button>}
 </section>
}

function BusinessStep({step,other,side,result}){
 const [open,set]=React.useState(false)
 const pair=other.steps.find(s=>s.role===step.role)
 const state=!pair?(side==='before'?'remove':'add'):pair.title===step.title&&pair.detail===step.detail?'same':'edit'
 return <>
   <button className="action-node" data-state={state} aria-expanded={open} onClick={()=>set(!open)}>
     <span><b>{step.title}</b><small>{step.detail}</small></span>
     <em>{{same:'Giữ',edit:'Sửa',add:'+ Thêm',remove:'− Bỏ'}[state]}</em>
   </button>
   {open&&<ActionSource step={step} result={result}/>}
 </>
}

function BusinessComparison({action,result,inspect,mode,setMode}){
 const pair=action.modes[mode]
 const history=/history/i.test(action.mode||'')
 const same=pair.before.api===pair.after.api
 return <section className="action-compare">
   <header><strong>{action.label}</strong>
     {action.modes.length>1&&<div>{action.modes.map((_,i)=>
       <button key={i} aria-pressed={mode===i} onClick={()=>setMode(i)}>{!i?'Mặc định':history?
          (action.defaultOn?'Tắt lịch sử':'Xem lịch sử'):action.mode+' = '+!action.defaultOn}</button>)}</div>}
     <small>Bấm từng bước để xem mã</small>
   </header>
   <div className="action-board" key={mode}>
     {['before','after'].map(side=>{
       const flow=pair[side],other=pair[side==='before'?'after':'before']
       const pos=result.paths.findIndex(p=>p.file===flow.file&&p.name===flow.name&&p[side].some(r=>r.api===flow.api))
       return <div key={side}><h4>{side==='before'?'Trước':'Sau'} · {flow.heading}</h4>
         {flow.steps.map((step,i)=><React.Fragment key={step.role}>
           {i>0&&<div className="action-down" aria-hidden="true">↓</div>}
           <BusinessStep {...{step,other,side,result}}/>
         </React.Fragment>)}
         {pos>=0&&<button className="action-api" onClick={()=>inspect(pos)}>Xem đường gọi API ↗</button>}
       </div>
     })}
   </div>
   {pair.after.warning&&<div className="route-test"><b>Nếu danh sách rỗng</b> · {pair.after.warning}</div>}
   {same&&<p>Hai bản cùng dùng {pair.after.api} ở chế độ này.</p>}
   <small>Đọc từ mã · Chưa xác nhận đường chạy. Nhãn Giữ chỉ áp dụng cho hành vi được mô tả.</small>
 </section>
}

export function TurnTree({scope,saved,loaded}){
 const [result,set]=React.useState(()=>saved?{...saved,frozen:true}:loaded||null)
 const [at,choose]=React.useState(0)
 const [only,filter]=React.useState(false)
 const [full,showFull]=React.useState(false)
 const [selection,select]=React.useState(null)
 const [mode,setMode]=React.useState(0)
 const lastAction=React.useRef(0)
 React.useEffect(()=>{
   if(saved||loaded)return
   let live=true
   async function read(){
     try{
       const data=await window.pywebview.api.review_flow(scope)
       if(live)set(data)
     }catch{if(live)set({error:'Không đọc được dữ liệu lượt này.'})}
   }
   read()
   return ()=>{live=false}
 },[JSON.stringify(scope)])
 if(!result)return <p role="status">Đang đối chiếu hai cây lời gọi từ mã…</p>
 const actions=result.actions||[]
 const active=selection??(actions.length?0:-1)
 const actionFlow=actions[active]
 const path=result.paths?.[at]
 if(!path&&!actionFlow)return <p role="status">{result.error||'Chưa nối được luồng JS/TS hoặc Python qua nhiều tệp. Tuyến FastAPI cần khớp duy nhất với lời gọi.'} Xem từng đoạn trong mục Dòng mã.</p>
 function inspect(i){select(-1);choose(i);showFull(false)}
 return <section className="turn-tree">
   <div className="change-nav">
     {!actionFlow&&!!actions.length&&<button onClick={()=>select(lastAction.current)}>← Theo thao tác</button>}
     <select aria-label="Chọn luồng xuyên tệp" value={actionFlow?'action'+active:at} onChange={e=>{
       const v=e.target.value
       if(v.startsWith('action')){lastAction.current=+v.slice(6);setMode(0);select(lastAction.current)}
       else inspect(+v)
     }}>
       {actions.map((a,i)=><option key={'action'+i} value={'action'+i}>Luồng nghiệp vụ · {a.label} · {a.file.split('/').at(-1)}</option>)}
       {result.paths.map((p,i)=><option key={i} value={i}>{i+1}/{result.paths.length} · {p.api?action(p.api)+' · '+p.api:p.name+' · '+p.file}</option>)}
     </select>
     {!actionFlow&&path.api&&<button onClick={()=>showFull(!full)}>{full?'Xem luồng gọn':'Cây lời gọi đầy đủ'}</button>}
     {!actionFlow&&(!path.api||full)&&<button aria-pressed={only} onClick={()=>filter(!only)}>Chỉ nhánh thay đổi</button>}
   </div>
   {saved?<small>Bản đối chiếu từ nhật ký và Git · {result.changed.length} tệp · Chỉ đọc</small>:<small>{result.created?.length?'Tệp tạo mới lấy từ nhật ký. Các tệp khác dùng mã lúc mở và đảo diff.':'Bản trước được dựng bằng cách đảo diff trên mã lúc mở.'} Có thể lẫn sửa đổi khác.{result.skipped?' Không phân tích được '+result.skipped+' tệp.':''}</small>}
   {actionFlow?<BusinessComparison key={active} action={actionFlow} result={result} inspect={inspect} mode={mode} setMode={setMode}/>:path.api&&!full?<RouteView key={at} path={path} result={result} scope={scope}/>:<>
   <small> Lời gọi từ mã · Chưa xác nhận chạy · Bấm hàm để xem toàn bộ mã và đường gọi.</small>
   <div className="tree-pair" key={at}>
     <div><h4>Trước</h4><Branch declarations={result.declarations} rows={path.before} only={only}/></div>
     <div><h4>Sau</h4><Branch declarations={result.declarations} rows={path.after} only={only}/></div>
   </div>
   </>}
 </section>
}
