import React,{useLayoutEffect,useRef,useState} from 'react'
import {ArrowDownLeft,CodeXml,Globe,Workflow} from 'lucide-react'

function pythonRows(edges,depth=0){
 return edges.flatMap(edge=>[
   {from:2,to:2,label:edge.name+'()',key:edge.key,note:edge.caller+'() · nếu tới dòng '+edge.call.line,depth,work:{files:[edge.target.file],fn:edge.name}},
   ...pythonRows(edge.children,depth+1)
 ])
}

function javaRows(edges,controllerFile,depth=0){
 const lane=ref=>ref.file===controllerFile?1:2
 return edges.flatMap(edge=>[
   {from:lane(edge.call),to:lane(edge.target),label:(edge.call.file===edge.target.file?'':edge.targetOwner+'.')+edge.name+'('+(edge.parameterTypes||[]).join(', ')+')',
    key:edge.key,issues:edge.issues,exception:edge.context==='Trong khối catch'||depth>0&&/báo lỗi$/.test(edge.context||''),
    note:[edge.repeated?'Đã mở ở bước khác':'',!depth&&/(thành công|báo lỗi)$/.test(edge.context||'')?'':edge.context,(edge.call.file===controllerFile?'Dòng ':edge.call.file.split('/').at(-1)+' · dòng ')+edge.call.line].filter(Boolean).join(' · '),depth,work:{files:[edge.target.file],fn:edge.name}},
   ...javaRows(edge.children,controllerFile,depth+1)
 ])
}

// Callbacks of an async call run later, and only one of the two outcomes does.
function javaGroups(flow){
 const file=flow.signature.file,outcome=edge=>/thành công$/.test(edge.context||'')?'success':/báo lỗi$/.test(edge.context||'')?'failure':'request'
 const of=kind=>javaRows(flow.javaCalls.filter(edge=>outcome(edge)===kind),file)
 return [{kind:'request',rows:[
   {from:0,to:1,label:flow.fn+'()',key:'bridge',issues:flow.signature.issues,note:flow.dynamic?'Dòng '+flow.signature.line:flow.request.code,work:{files:[file],fn:flow.fn}},...of('request')]},
   {kind:'success',block:'async',title:'Nếu tác vụ bất đồng bộ thành công',rows:of('success')},
   {kind:'failure',block:'async',title:'Nếu tác vụ bất đồng bộ báo lỗi',rows:of('failure')}
 ].filter(group=>group.rows.length)
}

// A backend request read from top to bottom: handler, processing, data.
function backendRows(call,withRules){
 const byKey=new Map(call.backend.calls.map(entry=>[entry.key,entry]))
 const lane=entry=>!entry?0:entry.kind==='data'?2:1
 const shown=call.backend.calls.filter(entry=>withRules||entry.kind!=='rule')
 const caller=entry=>{
   let parent=byKey.get(entry.parent)
   while(parent&&!shown.includes(parent))parent=byKey.get(parent.parent)
   return parent
 }
 return shown.map(entry=>{
   const tables=entry.kind==='data'&&call.backend.tables.filter(table=>entry.tables.includes(table.name))
   const ops=tables?tables.map(table=>table.name+' ('+[...new Set(table.uses.filter(use=>use.by===entry.name).map(use=>use.op.toLowerCase()))].join(', ')+')').join(', '):''
   return {from:lane(caller(entry)),to:lane(entry),label:entry.name+'()',key:'be|'+call.source+'|'+entry.key,
     note:ops||entry.detail||entry.owner,title:entry.detail,work:{files:[entry.target.file],fn:entry.name}}
 })
}

// Calls outside try or a promise chain stay in one plain list; the rest split by outcome.
function sourceSections(rows){
 const sections=[],blocks=new Map()
 for(const row of rows){
   const {flow}=row
   if(!flow){
     if(!sections.length||sections.at(-1).block!=null)sections.push({rows:[]})
     sections.at(-1).rows.push(row)
     continue
   }
   if(!blocks.has(flow.id)){
     const block={block:flow.id,kind:flow.kind,before:[],ok:[],fail:[],finally:[],after:[]}
     blocks.set(flow.id,block)
     sections.push(block)
   }
   blocks.get(flow.id)[flow.part].push(row)
 }
 return sections.flatMap(section=>{
   if(section.block==null)return [{kind:'request',rows:section.rows}]
   const {block,kind,before,ok,fail,after}=section
   const http=before.some(row=>row.network)
   return [
     {kind:'request',rows:before},
     {kind:'success',block,title:http?'Nếu yêu cầu thành công':'Nếu không có lỗi',rows:ok},
     {kind:'failure',block,title:kind==='try'?'Nếu khối try ném lỗi':'Nếu Promise bị từ chối',rows:fail},
     {kind:'request',title:'Luôn chạy sau cùng',tag:'finally',rows:section.finally},
     {kind:'request',title:'Chạy tiếp sau khi đã xử lý lỗi',tag:'then',rows:after}
   ].filter(group=>group.rows.length)
 })
}

export function SequenceMap({flow,hits,show,pick,layout,call,rules}){
 if(call)return <SequenceFlow {...{flow,hits,show,pick,layout,call,rules}}/>
 if(!flow.api)return <SourceSequence {...{flow,hits,show,pick,layout}}/>
 return <SequenceFlow flow={flow} hits={hits} show={show} pick={pick} layout={layout}/>
}

const noHandler='Nhóm này không tự bắt lỗi của yêu cầu HTTP · Nơi gọi có thể xử lý'
function SourceSequence({flow,hits,show,pick,layout}){
 const groups=flow.sourceGroups||[]
 const defaultIndex=groups.findIndex(group=>group.rows.some(row=>row.http))
 const [choice,setChoice]=useState(Math.max(0,defaultIndex))
 const picked=/^source-(\d+)-/.exec(pick)
 const index=picked?Number(picked[1]):choice
 const group=groups[index]
 if(!group)return <div className="seq-empty">
   <p>Chưa nối được điểm gọi từ trang này.</p>
   <button onClick={()=>show('start','Mã khai báo trang')}>Xem mã khai báo trang</button>
 </div>
 const basename=file=>file.split('/').at(-1)
 const components=new Map()
 groups.forEach((item,i)=>{
   const key=item.component+' · '+basename(item.file)
   if(!components.has(key))components.set(key,[])
   components.get(key).push({item,i})
 })
 const targets=[...new Set(group.rows.map(row=>row.target?.file).filter(Boolean))]
 const lanes=[
   ['Mã gọi',basename(group.file),group.file],
   ['Đích đã nối',targets.length===1?basename(targets[0]):targets.length?targets.length+' tệp':'Chưa nối được đích',targets.length===1?targets[0]:null],
   ['HTTP',group.rows.some(row=>row.http)?'Tuyến trong mã':'Chưa thấy trong nhóm']
 ]
 // The reply is drawn once per block, after its first request.
 const answered=new Set()
 const rows=group.rows.flatMap((row,i)=>{
   const key='source-'+index+'-'+i
   const {flow:place}=row
   const reply=row.http&&place?.part==='before'&&!answered.has(place.id)
   if(reply)answered.add(place.id)
   const sameFile=row.target?.file===group.file
   const to=row.target&&!sameFile?1:0
   return [
     {from:0,to,label:row.label,key,flow:place,work:row.target&&!sameFile&&{files:[row.target.file],fn:row.label.split('.').at(-1).replace(/\W.*$/,'')},note:['Dòng '+row.ref.line,row.context].filter(Boolean).join(' · ')},
     ...(row.http?[{from:to,to:2,flow:place,label:row.http.verb+' '+row.http.endpoint,key:key+'-http',network:true,work:row.http.backend&&{files:[row.http.backend.handler.file],fn:row.http.backend.name},
       note:[basename(row.http.file)+' · dòng '+row.http.line,row.http.backend?.name,
         row.http.backend?.prefixDefaults?.length?'Prefix mặc định trong mã':null].filter(Boolean).join(' · ')}]:[]),
     ...(reply?[
       {from:2,to,flow:{...place,part:'ok'},label:'Phản hồi API',key:key+'-http',network:true,reply:true},
       ...(to?[{from:1,to:0,flow:{...place,part:'ok'},label:'Trả kết quả về trang',key,reply:true}]:[])
     ]:[])
   ]
 })
 const sections=sourceSections(rows)
 const unhandled=group.rows.some(row=>row.http)&&!group.rows.some(row=>row.flow?.part==='fail')
 const select=({key,label,network})=>{
   const row=group.rows[Number(key.split('-')[2])]
   const route=[{label:group.component,file:group.file}]
   if(row.target)route.push({label:row.label,file:row.target.file,relation:'tham chiếu từ mã'})
   if(network)route.push({label:row.http.backend?'Handler FastAPI':'HTTP',file:row.http.backend?.handler.file,
     detail:row.http.endpoint,relation:'gửi HTTP'})
   show(key,label,route)
 }
 return <div className={layout==='cards'?'source-sequence':'source-sequence source-sequence-diagram'}>
   <label>Nhóm lời gọi <select value={index} onChange={event=>{
     const next=Number(event.target.value)
     setChoice(next)
     show('source-'+next+'-0',groups[next].rows[0].label)
   }}>
     {[...components].map(([name,options])=><optgroup key={name} label={name}>
       {options.map(({item,i})=><option key={i} value={i}>{item.label} · dòng {item.rows[0].ref.line}</option>)}
     </optgroup>)}
   </select></label>
   {layout==='cards'?<div className="execution-cards">
     <div className="execution-card-title"><Workflow aria-hidden="true"/><span>
       <strong>Lời gọi trong mã</strong><small>Chưa ghi nhận lượt chạy</small>
     </span></div>
     {unhandled&&<p className="seq-unhandled">{noHandler}</p>}
     {sections.map((section,i)=><section key={i} className={'execution-group '+section.kind} aria-label={section.title||'Lời gọi'}>
     {section.title&&<h3>{section.title}</h3>}<ol>{section.rows.map(row=>{
       const Icon=row.network?Globe:row.reply?ArrowDownLeft:CodeXml
       return <li key={row.key+row.label}><button type="button" aria-pressed={pick===row.key&&!row.reply} onClick={()=>select(row)}>
         <span className="execution-order" aria-hidden="true"/>
         <Icon className="execution-icon" aria-hidden="true"/>
         <span className="execution-label"><strong>{row.label}</strong><small>{row.note}</small></span>
         <span className="execution-type">{row.network?'HTTP':row.reply?'Trả kết quả':'Vị trí mã'}</span>
       </button></li>
     })}</ol></section>)}
   </div>:<SequenceDiagram {...{flow,hits,pick,lanes,select}} groups={sections} note={unhandled?noHandler:null} sourceOnly/>}
 </div>
}

function SequenceFlow({flow,hits,show,pick,layout,call,rules}){
 const fileName=path=>path.split('/').at(-1)
 const lanes=call?[
   ['Nhận yêu cầu',call.backend.name+'()',call.backend.handler.file],
   ['Xử lý',[...new Set(call.backend.calls.filter(entry=>entry.kind==='service'&&entry.owner).map(entry=>entry.owner))].slice(0,2).join(', ')||'Hàm đã nối'],
   ['Dữ liệu',call.backend.tables.length?call.backend.tables.length+' bảng':'Chưa thấy bảng']
 ]:flow.javafx?[
   [flow.entry==='initialize'?'Khởi tạo':flow.dynamic?'Sự kiện Java':'Giao diện FXML',fileName(flow.dynamic?flow.signature.file:flow.file),flow.file],
   [flow.dynamic?'Lớp xử lý':'Controller',flow.controller,flow.signature.file],
   ['Lớp Java liên quan','Chỉ lời gọi đã nối']
 ]:flow.bridge?[
   ['JavaScript',fileName(flow.file),flow.file],
   ['pywebview','js_api',flow.registration.file],
   ['Python',flow.fn+'()',flow.signature.file]
 ]:[
   ['Giao diện',fileName(flow.file),flow.file],
   ['Dịch vụ',fileName(flow.api.file),flow.api.file],
   flow.backend?['FastAPI',flow.backend.name+'()',flow.backend.handler.file]:['API',flow.endpoint]
 ]
 const groups=call?[{kind:'request',rows:[
   ...call.backend.guards.map(entry=>({from:0,to:0,label:entry.name+'()',key:'be|'+call.source+'|'+entry.key,note:entry.detail||'Kiểm tra trước khi xử lý',work:{files:[entry.target.file],fn:entry.name}})),
   ...backendRows(call,rules)
 ]}]:flow.javafx?javaGroups(flow):flow.bridge?[{kind:'request',rows:[
   {from:0,to:1,label:'1. '+flow.fn+'()',key:'request'},
   {from:1,to:2,label:'2. Gọi phương thức Python đã đăng ký',key:'bridge',work:{files:[flow.signature.file],fn:flow.fn}},
   ...pythonRows(flow.pythonCalls||[]),
   {from:2,to:1,label:'3. Trả kết quả khi phương thức hoàn tất',key:'bridge',reply:true},
   {from:1,to:0,label:'4. Tiếp tục sau await nếu Promise thành công',key:'request',reply:true}
 ]}]:[
   {kind:'request',rows:[
     {from:0,to:1,label:'1. '+flow.fn,key:'request',work:{files:[flow.api.file],fn:flow.fn}},
     {from:1,to:2,label:'2. '+flow.verb+' '+flow.endpoint,key:'http',network:true,work:flow.backend&&{files:[flow.backend.handler.file],fn:flow.backend.name},
      note:flow.timeoutMs?'Tối đa '+flow.timeoutMs/1000+' giây':null}
   ]},
   {kind:'success',title:'Nếu yêu cầu thành công',rows:[
     {from:2,to:1,label:'3. Phản hồi API',key:'response',network:true,reply:true},
     {from:1,to:0,label:'4. Trả dữ liệu về giao diện',key:'return',reply:true},
     {from:0,to:0,label:flow.profile?'5. Hiện tên học sinh':flow.promiseCatch?'5. Chạy hàm xử lý kết quả':'5. Tiếp tục sau await',key:'ok'}
   ]},
   {kind:'failure',title:flow.promiseError==='then-rejection'?'Nếu Promise của dịch vụ bị từ chối':
     flow.promiseCatch?'Nếu chuỗi Promise bị từ chối':'Nếu khối try ném lỗi',rows:[
     ...(flow.promiseError==='then-rejection'?[{from:1,to:0,label:'3. Promise của dịch vụ bị từ chối',key:'rejection',reply:true}]:[]),
     {from:0,to:0,label:(flow.promiseError==='then-rejection'?'4. ':'3. ')+
       (flow.retry?'Đặt trạng thái lỗi để hiện nút “Thử lại”':flow.onlyLog?'Ghi lỗi vào console':
         flow.promiseError==='then-rejection'?'Chạy hàm xử lý Promise bị từ chối':flow.promiseCatch?'Chạy .catch()':'Chạy khối catch'),key:'fail'}
   ]}
 ]
 const select=({key,label,from,to,network,reply})=>show(key,label.replace(/^\d+\. /,''),[...new Set([from,to])].map((i,index)=>({
   label:lanes[i][0],detail:lanes[i][1],file:lanes[i][2],
   relation:index?(network?(reply?'phản hồi HTTP':'gửi HTTP'):(reply?'trả kết quả':'gọi hàm')):undefined
 })))
 if(layout==='cards')return <div className="execution-cards">
   <div className="execution-card-title">
     <Workflow aria-hidden="true"/>
     <span><strong>Luồng từ mã</strong><small>Chưa có bản ghi chạy liên kết</small></span>
   </div>
   {groups.map(({kind,title,rows})=><section key={kind} className={'execution-group '+kind} aria-label={title||'Gửi yêu cầu'}>
     {title&&<h3>{title}</h3>}
     <ol>{rows.map(row=>{
       const step=/^(\d+)\. (.*)$/.exec(row.label)
       const Icon=row.network?Globe:row.reply?ArrowDownLeft:CodeXml
       const source=lanes[row.from][0]+(row.from===row.to?'':' → '+lanes[row.to][0])
       return <li key={row.key+row.label}>
         <button type="button" aria-pressed={pick===row.key} onClick={()=>select(row)}>
           <span className="execution-order">{step?.[1]}</span>
           <Icon className="execution-icon" aria-hidden="true"/>
           <span className="execution-label"><strong>{step?.[2]||row.label}</strong><small>{row.note||source}</small></span>
           <span className="execution-type">{row.network?'HTTP':row.reply?'Trả kết quả':'Lời gọi'}</span>
         </button>
       </li>
     })}</ol>
   </section>)}
 </div>
 return <SequenceDiagram {...{flow,hits,pick,lanes,groups,select,call}}/>
}

function SequenceDiagram({flow,hits,pick,lanes,groups,select,call,note:remark,sourceOnly=false}){
 const diagram=useRef(null)
 useLayoutEffect(()=>{
   const map=diagram.current
   function fit(){
     const width=map.offsetWidth
     const height=map.offsetHeight
     if(!width||!height)return
     map.style.setProperty('--sequence-width',width+'px')
     map.style.setProperty('--sequence-height',height+'px')
   }
   const observer=new ResizeObserver(fit)
   observer.observe(map)
   fit()
   return ()=>observer.disconnect()
 },[])
 const x=lane=>(lane+.5)*100
 const renderGroup=({kind,title,tag,rows},index,list)=><section className={'seq-group '+kind} key={kind+index} aria-label={title||'Gửi yêu cầu'}>
     {title&&<h3><b>{tag||(index?'else':list.length>1?'alt':'opt')}</b> {title}</h3>}
     {rows.map(({from,to,label,key,reply,note,network,depth,work,issues,exception})=>{
       const same=from===to
       const reversed=from>to
       const left=x(Math.min(from,to))/3+'%'
       const own=work?hits.filter(hit=>work.files.includes(hit.path)&&(!hit.e.action||!hit.e.name||hit.e.name===work.fn)):[]
       const hit=own.find(entry=>entry.active)||own[0]
       const open=()=>select({key,label,from,to,network,reply})
       return <div className={'seq-row'+(same?' self':'')+(reversed?' reverse':'')+(reply?' reply':'')+(network?' network':'')+(depth!==undefined?' python-call-row':'')+(hit?hit.active?' ai-live':' ai-done':'')} key={key+label} style={{'--step-start':left,'--span':Math.abs(from-to)||1,'--python-depth':depth}}>
        <button data-last={same&&from===2||undefined} data-exception={exception||undefined} aria-pressed={pick===key&&!(sourceOnly&&reply)} onClick={open}>
          {flow.javafx&&typeof label==='string'?label.split(/(?=\()/).map((part,i)=><React.Fragment key={i}>{i>0&&<wbr/>}{part}</React.Fragment>):typeof label==='string'?label.split(/(?<=[a-z.])(?=[A-Z])/).map((word,i)=><React.Fragment key={i}>{i>0&&<wbr/>}{word}</React.Fragment>):label}{note&&<small>{note}</small>}
          {issues?.length>0&&<span className="seq-issues">{issues.map((issue,i)=><small className="seq-issue" key={i}>{issue.callback?'Trong hàm gọi lại · ':''}{issue.kind==='catch'?'Bắt':'Có thể ném'} {issue.type} · {work.files[0].split('/').at(-1)}:{issue.line}</small>)}</span>}
          {hit&&<em className={hit.active?'work-badge running':'work-badge'}>{hit.e.agent} · {hit.verb}</em>}
        </button>
        <span className="seq-arrow" aria-hidden="true" onClick={open}/>
       </div>
     })}
    </section>
 // Success and error of one block share a frame; everything else stands alone.
 const frames=[]
 for(const group of groups){
   const outcome=group.kind!=='request'
   const last=frames.at(-1)
   if(outcome&&last?.outcome&&last.block===group.block)last.groups.push(group)
   else frames.push({outcome,block:group.block,groups:[group]})
 }
 return <div className="seq-scroll">
  <section ref={diagram} className={flow.javafx?"seq-map javafx-sequence":"seq-map"} aria-label="Sơ đồ tuần tự">
   <div className="seq-caption">{call?'Đọc từ mã theo thứ tự dòng gọi · Nhánh thực tế phụ thuộc điều kiện':sourceOnly?'Vị trí lời gọi trong mã · Thứ tự thực tế phụ thuộc nhánh và callback':flow.javafx?'JavaFX · '+(flow.javaCompiler?'Mỗi hàm mở rộng một lần':'Phân tích cơ bản, có thể thiếu liên kết')+(flow.javaLimited?' · Đã giới hạn số bước':''):flow.bridge?'Lời gọi có căn cứ trong mã · Các nhánh Python chỉ chạy nếu tới dòng gọi':flow.backend?'Khớp khai báo FastAPI trong mã':flow.backendAmbiguous?'Có nhiều tuyến FastAPI khớp · Sơ đồ dừng tại API':'Phân tích mã frontend'} · Chưa ghi nhận lượt chạy{remark&&<b>{remark}</b>}</div>
   {flow.javaUnknown?.length>0&&<details className="java-unknown"><summary>{flow.javaUnknown.length} vị trí chưa xác định được đích gọi</summary>
    <ul>{flow.javaUnknown.map((u,i)=><li key={i}>{u.name}() · {u.file.split('/').at(-1)}:{u.line}</li>)}</ul></details>}
   <div className="seq-lanes">
    {lanes.map(([name,file,path])=>{
     const active=path&&hits.find(hit=>hit.path===path&&hit.active)
     return <div key={name} className={active?'ai-touch':undefined}><strong>{name}</strong><code>{flow.javafx&&typeof file==='string'?file.split(/(?=Controller$)/).map((s,i)=><React.Fragment key={i}>{i>0&&<wbr/>}{s}</React.Fragment>):file}</code>
     {active&&<span className="work-badge running">{active.e.agent} · {active.verb}</span>}</div>
    })}
   </div>
   <div className="seq-body">
    <div className="seq-lifelines" aria-hidden="true"><i/><i/><i/></div>
    {frames.map((frame,i)=>frame.outcome?<div className="seq-alternatives" key={i}>{frame.groups.map(renderGroup)}</div>:
      <React.Fragment key={i}>{frame.groups.map(renderGroup)}</React.Fragment>)}
   </div>
  </section>
 </div>
}
