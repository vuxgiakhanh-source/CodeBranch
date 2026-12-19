function start(index,project){
 const runtime=document.querySelector('#runtime-help'),cmd=document.querySelector('#runtime-command')
 const quote=value=>"'"+value.replaceAll("'","''")+"'"
 const updateCommand=()=>{
   const node=document.querySelector('#runtime-env').value==='Node.js'
   const field=document.querySelector('#runtime-start')
   field.parentElement.hidden=node
   field.parentElement.style.display=node?'none':'flex'
   document.querySelector('#runtime-sdk').hidden=!node
   const fn=field.value.trim()
   const link=document.querySelector('#link-task')
   document.querySelector('#runtime-target').textContent=project.root+' · '+(link.checked&&link.value?'Gắn với #'+link.value.slice(-6):'Lượt chạy độc lập')
   const flag=link.checked&&link.value?' --ai-run '+quote(link.value):''
   cmd.textContent='Set-Location -LiteralPath '+quote(project.root)+'\npython '+quote(project.recorder||'trace_run.py')+flag+ (node?' --node':fn?' --start '+quote(fn):'')+' -- '+quote(document.querySelector('#runtime-entry').value)
   document.querySelector('#runtime-copy').textContent='Sao chép lệnh'
 }
 document.querySelector('#runtime-guide').onclick=()=>{
   const current=layerFocus?.runtime?layerFocus.aiRun:layerFocus?.task&&!layerFocus.ambiguous?layerFocus.run:null
   const link=q('#link-task')
   link.checked=false
   link.value=current||''
   q('#link-label').hidden=!current
   q('#link-label span').textContent='Liên kết với tác vụ AI #'+current?.slice(-6)
   updateCommand();runtime.showModal()
 }
 runtime.oninput=updateCommand
 document.querySelector('#runtime-env').onchange=()=>{
   const input=document.querySelector('#runtime-entry')
   if(['main.py','main.js'].includes(input.value))input.value=document.querySelector('#runtime-env').value==='Node.js'?'main.js':'main.py'
   updateCommand()
 }
 document.querySelector('#runtime-copy').onclick=async()=>{
   try{await navigator.clipboard.writeText(cmd.textContent);document.querySelector('#runtime-copy').textContent='Đã sao chép'}
   catch{window.getSelection().selectAllChildren(cmd);document.querySelector('#runtime-copy').textContent='Nhấn Ctrl+C'}
 }
const root=document.getElementById('mind'),q=s=>root.querySelector(s)
let comparisonEntries=[], comparisonToken=0
const comparisonProject=project.key
const comparisonIndex=window.codeBranchDesktop&&window.pywebview?.api?.saved_comparisons
 ?window.pywebview.api.saved_comparisons(comparisonProject).catch(()=>[])
 :Promise.resolve([])
comparisonIndex.then(items=>{
 if(project.key!==comparisonProject||!root.isConnected)return
 comparisonEntries=items
 if(mode==='stream')renderHistory()
}).catch(()=>{})
async function openArchivedComparison(item){
 if(selecting||reloading||project.key!==comparisonProject)return
 window.closeAudit?.()
 const request=++requestNumber,token=++comparisonToken
 const valid=()=>token===comparisonToken&&request===requestNumber&&!selecting&&!reloading&&project.key===comparisonProject&&root.isConnected
 const api=window.pywebview.api
 const record=await api.saved_comparisons(comparisonProject,item.id).catch(()=>null)
 if(!valid())return
 if(!record?.result||record.scope?.[0]!==comparisonProject)return
 const {scope,result}=record
 const evidence=api.history_evidence(comparisonProject,item.run,scope[2],scope[3])
   .then(data=>data?.scope?.slice(0,4).every((value,i)=>value===scope[i])?data:null).catch(()=>null)
 window.openAudit({index,prefix:project.prefix,selection:{project:comparisonProject},valid,tab:5,history:{
   id:item.run,page:'compare',items:[],actor:item.source,record,evidence,
   frozenFiles:result.changed||[],downloadLog
 }})
}
const presentation=document.createElement('button')
presentation.type='button'
presentation.id='presentation-mode'
q('#flow-tabs').prepend(presentation)
function setPresentation(simple){
 root.classList.toggle('simple',simple)
 presentation.textContent=simple?'Chi tiết kỹ thuật':'Theo dõi gọn'
 presentation.title=simple?'Mở bốn tầng, nhật ký và danh sách tệp':'Trở về sơ đồ và kết quả'
}
setPresentation(!window.technicalDefault&&window.restoredChatState?.simple!==false)
presentation.onclick=()=>{
 const simple=!root.classList.contains('simple')
 setPresentation(simple)
 if(simple){
   if(activeView!=='graph')viewTab('graph')
   if(layer!==0)chooseLayer(0)
 }
 window.saveChatCheckpoint?.().catch(()=>{})
}

let rows
const leaves=[],functionsByFile=new Map(),fileNodes=new Map()
let overview,changedOnly=false
const openedFolders=new Set([''])
function buildOverview(){
 fileNodes.clear()
 const folder=(name,path)=>({name,path,children:[],count:0,dirty:0,open:openedFolders.has(path)})
 overview=folder(project.root.split(/[\\/]/).pop(),'')
 for(const [path,code] of project.files){
   if(changedOnly&&!code)continue
   const parts=path.split('/')
   if(parts.length===1||parts[0].startsWith('.'))parts.unshift('Gốc và cấu hình')
   let n=overview
   n.count++;if(code)n.dirty++
   for(const part of parts.slice(0,-1)){
     let sub=n.children.find(child=>child.name===part&&child.children)
     if(!sub){sub=folder(part,n.path+'/'+part);sub.parent=n;n.children.push(sub)}
     n=sub;n.count++;if(code)n.dirty++
   }
   const file={name:parts.at(-1),file:path,path:'file:'+path,code,dirty:code?1:0,parent:n}
   const functions=functionsByFile.get(path)
   if(functions?.length){
     file.children=functions
     file.open=openedFolders.has(file.path)
     for(const leaf of functions)leaf.parent=file
   }
   fileNodes.set(path,file)
   n.children.push(file)
 }
 overview.children.sort((a,b)=>b.dirty-a.dirty||b.count-a.count)
 q('#gitbranch').textContent='⑂  '+project.branch
 q('#lastcommit').textContent='Commit gần nhất · '+(project.commit||'—')
 q('#changed').textContent=project.changed===null?'Git chưa sẵn sàng':project.changed?project.changed+' tệp chưa commit':'Không có thay đổi Git'
 const added=project.files.filter(([,c])=>c==='??').length
 q('#working').textContent=added&&project.changed!==null?'Gồm '+added+' tệp mới chưa theo dõi':''
 q('input').disabled=false
}
function fileDetail(n){
 inspected=n.path
 panel.hidden=false
 panel.innerHTML='<button>Đóng</button><b></b><div class="path"></div><div></div>'
 panel.querySelector('b').textContent=n.name
 panel.querySelector('.path').textContent=project.root+'/'+n.file
 panel.lastChild.textContent=project.changed===null?'Chưa có thông tin Git':!n.code?'Không có thay đổi Git':n.code==='??'?'Tệp mới chưa được Git theo dõi':'Trạng thái Git · '+n.code+' · '+(n.code.includes('D')?'Đã xóa':n.code.includes('A')?'Đã thêm':'Có thay đổi')
 panel.querySelector('button').onclick=()=>panel.hidden=true
 const functions=functionsByFile.get(n.file)||[]
 if(functions.length){
   const heading=document.createElement('h4')
   heading.textContent=functions.length+' hàm và phương thức'
   panel.append(heading)
   for(const fn of functions){
     const button=document.createElement('button')
     button.className='trace-log'
     button.textContent=fn.name+' · Dòng '+fn.row[2]
     button.onclick=()=>{selected=fn.id;detail(fn,true)}
     panel.append(button)
   }
 }
 panel.scrollTop=0
}
function rebuild(next){
 index=next;rows=index.rows
 leaves.length=0;functionsByFile.clear()
 q('#count').textContent=index.errors.length?index.errors.length+' tệp chưa đọc được cú pháp':''
 q('#count').title=[rows.length+' hàm và phương thức đã đọc',...index.errors.slice(0,12)].join('\n')
 for(const row of rows){
   const file=project.prefix+row[0]
   if(!functionsByFile.has(file))functionsByFile.set(file,[])
   const name=[row[4],row[1]].filter(Boolean).join('.')+'()'
   const group=functionsByFile.get(file)
   const path='fn:'+file+'/'+name
   const leaf={name,row,id:leaves.length,path:group.some(n=>n.name===name)?path+':'+row[2]:path}
   leaves.push(leaf);group.push(leaf)
 }
}
rebuild(index)
buildOverview()
const f=q('.field'),world=q('.world'),panel=q('aside')
const layerBar=q('#run-layers'),layerHost=q('#run-overview'),paintOverview=window.createOverview(layerHost)
let layer=0,layerFocus=null,originEvent=null,selectionPath=null,businessStep=null,runtimeFlow=null,shownFlow=null,runHeading=null
const {observationKey,syncObservation,taskItems,evidence,matchingCalls}=window.observations
const runPicker=q('#trace-runs'),groupPicker=q('#call-group'),detailZoom=q('#detail-zoom')
const ratios=[1,1,1,1]
const [zoomOut,zoomReset,zoomIn]=detailZoom.querySelectorAll('button')
const zoomSlider=q('#detail-zoom-slider')
const freeDiagramZoom=()=>layer===0&&window.codeBranchDesktop&&(!archived||archived.review)
const freeMindMap=()=>layerHost.querySelector('.mm-viewport')
function setDetailZoom(value){
 const previous=ratios[layer]
 const scrollHost=layerHost.querySelector('.bm-canvas')||layerHost
 const scrollTop=scrollHost.scrollTop
 const map=freeMindMap()
 const free=freeDiagramZoom()&&!map
 if(!Number.isFinite(value*100)||value<=0)return
 const next=free?value:Math.max(.5,Math.min(2.5,Math.round(value*100)/100))
 ratios[layer]=next
 layerHost.style.setProperty('--detail-scale',next)
 const percent=Math.round(next*100)
 zoomReset.title='Đặt lại mức phóng theo khung · 100% là mức ban đầu'
 zoomReset.textContent=(percent||Number((next*100).toPrecision(2)))+'%'
 zoomSlider.value=percent
 zoomSlider.setAttribute('aria-valuetext',percent+'%')
 zoomOut.disabled=!free&&next<=.5
 zoomIn.disabled=!free&&next>=2.5
 if(previous!==next){scrollHost.scrollTop=scrollTop*next/previous;if(layer===2&&!map&&!layerHost.querySelector('.step-deep'))displayLayer()}
}
zoomOut.onclick=()=>setDetailZoom(freeDiagramZoom()?ratios[layer]/1.2:ratios[layer]-.1)
zoomReset.onclick=()=>{
 setDetailZoom(1)
 freeMindMap()?.dispatchEvent(new CustomEvent('diagramzoom',{bubbles:true,detail:{reset:true}}))
}
zoomIn.onclick=()=>setDetailZoom(freeDiagramZoom()?ratios[layer]*1.2:ratios[layer]+.1)
zoomSlider.oninput=()=>setDetailZoom(zoomSlider.valueAsNumber/100)
layerHost.addEventListener('wheel',e=>{
 if(e.target.closest('.engineering')?.querySelector('.architecture-empty'))return
 const overDiagram=e.target.closest('.mm-viewport,.seq-scroll')
 const shortcut=e.ctrlKey||e.metaKey
 const freeArchitectureWheel=layer===2&&!e.target.closest('.step-deep')
 if(detailZoom.hidden||!e.deltaY||(!overDiagram&&!shortcut&&!freeArchitectureWheel))return
 e.preventDefault()
 const map=freeMindMap()
 const previous=ratios[layer]
 const surface=map?.querySelector('.mm-surface')?.getBoundingClientRect()
 setDetailZoom(previous*Math.exp(-e.deltaY*.0015))
 if(surface&&previous!==ratios[layer]){
   const ratio=1-ratios[layer]/previous
   map.dispatchEvent(new CustomEvent('diagramzoom',{bubbles:true,detail:{
     x:(e.clientX-(surface.left+surface.width/2))*ratio,
     y:(e.clientY-(surface.top+surface.height/2))*ratio
   }}))
 }
},{passive:false})
groupPicker.onchange=()=>{
 const group=window.observations.executionGroups(all[0].items)[Number(groupPicker.value)]
 if(group)chooseLayer(1,group.root)
}
function updateGroup(items,current){
 groupPicker.hidden=layer!==1||!current.runtime
 if(groupPicker.hidden)return
 const groups=window.observations.executionGroups(items)
 const group=groups.find(g=>g.calls.includes(current))
 if(!group){groupPicker.hidden=true;return}
 const labels=groups.map((g,i)=>'Lượt '+(i+1)+' · '+g.calls.length+' lời gọi'+(g.calls.some(c=>c.failed)?' · Có lỗi':''))
 const key=JSON.stringify(labels)
 if(groupPicker.dataset.key!==key){
   groupPicker.dataset.key=key
   groupPicker.replaceChildren(...labels.map((label,i)=>new Option(label,String(i))))
 }
 groupPicker.value=String(groups.indexOf(group))
 const path=[current]
 const calls=new Map(group.calls.map(c=>[c.id,c]))
 let parent=calls.get(current.parentCall)
 while(parent&&parent.order<path[0].order){path.unshift(parent);parent=calls.get(parent.parentCall)}
 const summary=q('#trace-summary')
 summary.textContent=path.map(c=>c.fn+'()').join('  →  ')
 summary.title=summary.textContent
}

function updateContext(items){
 const bar=q('#trace-context'),current=layerFocus
 const deep=mode==='stream'&&businessStep&&layer>0&&!archived&&!all[0]?.event?.runtime
 const sourceFromRuntime=runtimeFlow!==null&&!!all[0]?.event?.runtime
 q('#trace-match').hidden=!!deep||sourceFromRuntime
 if(deep||sourceFromRuntime){
   bar.hidden=false
   groupPicker.hidden=runPicker.hidden=true
   q('#resume-live').hidden=tracking||sourceFromRuntime
   q('#trace-summary').textContent=businessStep?.label||'Sơ đồ từ mã hiện tại'
   return
 }
 bar.hidden=mode!=='stream'||!current
 if(bar.hidden){
   groupPicker.hidden=runPicker.hidden=true
   q('#resume-live').hidden=true
   q('#trace-match').hidden=true
   const summary=q('#trace-summary')
   summary.textContent=summary.title=''
   return
 }
 const runtime=current.runtime
 const aiRun=runtime?current.aiRun:current.task&&!current.ambiguous?current.run:null
 const runs=held?.runs||stream.runs||[]
 const linked=aiRun?runs.filter(r=>r.event.runtime&&r.event.aiRun===aiRun):[]
 const status=q('#trace-summary')
 const head=items[0]
 const live=tracking&&!archived
 const missing=!current.staticOnly&&!items.includes(current)
 const label=current.fn||current.name||selectionPath||current.file||current.label||''
 const other=!archived&&head&&head!==current?' · Mới nhất: '+(head.agent||'')+' '+(head.label||head.action||''):''
 const source=runtime?'Chương trình':current.staticOnly?'Chỉ mục hiện tại':current.agent||'AI'
 const message=missing?'Ngoài cửa sổ dữ liệu trực tiếp':current.staticOnly?'Chưa xác định lần chạy':evidence(items,current)
 status.textContent=[source+(current.run?' #'+current.run.slice(-6):''),label,message].filter(Boolean).join(' · ')+other
 status.title=status.textContent
 updateGroup(items,current)
 q('#resume-live').hidden=live||!!archived&&!archived.review
 q('#resume-live').textContent=archived?.review?'Về trực tiếp':'Theo dõi tiếp'
 const options=[]
 if(layer===1||linked.length||current.aiRun){
   options.push([aiRun||'',aiRun?'Hoạt động AI · #'+aiRun.slice(-6):'Chưa liên kết AI',!aiRun])
   for(const r of linked)options.push([r.id,'Chương trình · #'+r.id.slice(-6)+' · '+new Date(r.stamp*1000).toLocaleTimeString('vi-VN')])
   if(runtime&&!linked.some(r=>r.id===current.run))options.push([current.run,'Thực thi chương trình'])
   if(!runtime&&!linked.length)options.push(['','Chưa có lượt chạy liên kết',true])
 }
 runPicker.hidden=!options.length
 const key=JSON.stringify(options)
 if(runPicker.dataset.key!==key){
   runPicker.dataset.key=key
   runPicker.replaceChildren(...options.map(([id,text,disabled])=>Object.assign(new Option(text,id),{disabled:!!disabled})))
 }
 if(options.length)runPicker.value=runtime?current.run:aiRun||''
}
runPicker.onchange=()=>{if(runPicker.value)openRun(runPicker.value,runPicker,layerFocus,layer)}
q('#resume-live').onclick=()=>{if(archived?.review){window.closePromptReview?.();if(archived?.review)goLive()}else if(!tracking)q('#track').click()}

const dock=q('#run-dock'),dockTabs=[...dock.querySelectorAll('nav button')]
const paintNode=window.createNodeInfo(q('#node-info'))
let dockTab=0
function showDockTab(i){
 dockTab=i
 dockTabs.forEach((button,j)=>button.setAttribute('aria-pressed',String(i===j)))
 if(!dock.hidden)paintNode({event:layerFocus,items:all[0].items,tab:i,go:chooseLayer})
}
dockTabs.forEach((button,i)=>button.onclick=()=>{
 if((i===1)===q('#codex-chat').hidden)q('#chat-toggle').click()
 showDockTab(i)
})
q('#dock-chat').hidden=!window.codeBranchDesktop
function selectStep(event){
 suspend()
 businessStep=null
 if(layerFocus!==event)q('#trace-match').replaceChildren()
 layerFocus=event
 if(!q('#codex-chat').hidden)q('#chat-close').click()
 displayLayer()
}
// The heading names the function on screen. The AI run moves to the line below it.
function paintHeading(){
 if(mode!=='stream'||!runHeading)return
 const runtime=!!all[0]?.event?.runtime
 const step=runtime?null:businessStep||(layer===0&&shownFlow?.project===project.key?shownFlow.step:null)
 const heading=q('#view-title')
 const overview=!step&&layer===0&&layerHost.querySelector('.dense-map')
 heading.textContent=heading.title=step?step.functionName:overview?project.root.split(/[\\/]/).at(-1):runHeading.title
 const review=archived?.review
 if(review&&!step&&!overview)heading.textContent=heading.title=review.request.split('\n').find(line=>line.trim())||'Đối chiếu prompt'
 q('.status').textContent=step||overview?'Sơ đồ từ mã hiện tại · '+project.root.split(/[\\/]/).at(-1):
   review?review.agent+' · Lượt '+review.turn.slice(-8)+' · '+archived.changes.length+' tệp đã lưu':runHeading.status
 q('.status').title=q('.status').textContent
}
function displayLayer(){
 const enabled=mode==='stream'
 root.classList.toggle('overview-layer',enabled&&layer===0)
 root.classList.toggle('replay',!!archived)
 const runtime=!!all[0]?.event?.runtime
 const items=all[0]?.items||[]
 root.classList.toggle('runtime-view',enabled&&runtime)
 if(enabled){
   paintHeading()
   updateContext(items)
   const traceSummary=q('#trace-summary')
   traceSummary.title=traceSummary.textContent
 }
 else q('#trace-context').hidden=true
 layerBar.hidden=!enabled
 q('#run-screen-actions').hidden=!enabled
 q('#pause-flow').hidden=!!archived
 q('#stop-flow').hidden=!!archived
 const sourceFromRuntime=runtime&&runtimeFlow!==null
 const focusedDiagram=layer>0&&(sourceFromRuntime||!!businessStep&&!runtime)
 layerHost.hidden=!enabled||layer===1&&!focusedDiagram
 detailZoom.hidden=layerHost.hidden||layer===0&&runtime&&!sourceFromRuntime&&!window.observations.useRecordedMap(window.observations.executionGroups(items))
 if(!detailZoom.hidden){
   q('#trace-context').hidden=false
   setDetailZoom(ratios[layer])
 }
 world.inert=!layerHost.hidden
 q('.zoom').inert=!layerHost.hidden
 q('#fit').title=enabled&&runtime?'Về 100% tại lời gọi được chọn':'Căn lại toàn bộ sơ đồ'
 layerButtons.forEach((button,i)=>button.setAttribute('aria-pressed',String(i===layer)))
 dock.hidden=!enabled||!runtime||sourceFromRuntime||layer!==0||root.classList.contains('inspector-open')
 root.classList.toggle('with-dock',!dock.hidden)
 if(!dock.hidden)showDockTab(q('#codex-chat').hidden?(dockTab===1?0:dockTab):1)
 const focus=selectionPath&&layerFocus?{...layerFocus,file:selectionPath}:layerFocus
 paintOverview(layerHost.hidden?null:{items,layer,index,projectId:project.key,projectName:project.root.split(/[\\/]/).at(-1),prefix:project.prefix,focus,go:chooseLayer,onSelect:selectStep,onProjectMap:()=>goHome(),onBusinessZoomReset:()=>setDetailZoom(1),
   projectFiles:project.files,onProjectFile:path=>revealFile(path),
   onFlowShown:step=>{shownFlow=step&&{project:project.key,step};paintHeading()},
   liveActivity:archived?[]:[...stream.events,...stream.changes],
   followingLive:tracking&&!archived&&!runtime,
   onFollowLive:()=>{if(archived)goLive();else if(!tracking)q('#track').click()},
   businessStep:!runtime||sourceFromRuntime?businessStep:null,
   runtimeFlow:sourceFromRuntime?runtimeFlow:null,recordedRunId:runtime?selectedRun:null,
   onRuntimeFlow:value=>{runtimeFlow=value;businessStep=null;setDetailZoom(1);displayLayer()},
   onBusinessStep:step=>{
     const dashboardState=step&&step.flow===businessStep?.flow?businessStep.dashboardState:undefined
     businessStep=dashboardState?{...step,dashboardState}:step
     if(step)suspend()
     // Clearing the step must repaint, or the old function stays on screen.
     if(layer>0||!step)displayLayer()
   },
   onDashboardChange:state=>{
     if(!businessStep)return
     businessStep={...businessStep,dashboardState:state}
     displayLayer()
   },
   onStepSource:(file,reference)=>{
     if(!businessStep)return
     const {files,locations}=businessStep
     businessStep={...businessStep,sourceFile:file,
       files:reference&&!files.includes(file)?[...files,file]:files,
       locations:reference?[reference,...locations.filter(location=>
         location.file!==reference.file||location.line!==reference.line)]:locations}
     chooseLayer(3)
   },
   zoom:ratios[layer],archived:!!archived})
}
function chooseLayer(next,event){
 // Leaving the map with a function chosen but no branch selected keeps that function in every layer.
 if(!event&&layer===0&&next>0&&!businessStep&&runtimeFlow===null&&!all[0]?.event?.runtime&&shownFlow?.project===project.key){
   businessStep=shownFlow.step
   suspend()
 }
 layer=next
 if(!event&&(businessStep||runtimeFlow!==null)){
   setInspector(false)
   layerHost.scrollTop=0
   displayLayer()
   return
 }
 if(event){
   businessStep=null
   if(layerFocus!==event)q('#trace-match').replaceChildren()
   if(!archived)suspend()
   if(event.staticOnly&&!layerFocus?.staticOnly)originEvent=layerFocus
   if(!event.staticOnly)originEvent=null
   if(event!==layerFocus)selectionPath=null
   layerFocus=event
 }
 if(next<2&&layerFocus?.staticOnly){layerFocus=originEvent;originEvent=null}

 const detail=layerFocus&&!layerFocus.staticOnly&&all[0]?.items?.includes(layerFocus)
 setInspector(!!detail&&next===1&&!!event)
 displayLayer()
 layerHost.scrollTop=0
 if(next===1){
   folds.clear()
   if(layerFocus?.agent)folds.set(layerFocus.agent,false)
   canvas.reset();drawTrace();fit()
   const target=all.find(n=>n.event===layerFocus)
   if(target&&target.y*z+y>f.clientHeight-90)focusTrace(target)
 }
 if(detail&&next===1&&event){
   const node={event:layerFocus,routeFile:selectionPath}
   if(tracking&&!archived)explainStep(node,true)
   else traceDetail(node,false)
 }
}
const layerButtons=[...layerBar.querySelectorAll('button')]
layerButtons.forEach((button,index)=>button.onclick=()=>chooseLayer(index))
const viewports=new Map()
let mode='home',selected=-1,z=1,x=0,y=0,W,H,all=[],flowPath=null
let tracking=true,latest=null,shown=null,inspected=null,branch=[]
let recentChanges=[], historyEdit=null, recentEvents=[]
const match=(n,c)=>c&&n.row&&n.row[0]===c.file&&n.row[1]===c.name&&n.row[4]===c.owner
const colors=['#398783','#8462ba','#b05282','#c47c32','#3982bd']

let stream={agents:[],events:[],changes:[],session:null},level=1,signature='',focusKey=''
const folds=new Map(),levels=q('#levels')
let activeView='graph',frozen=false,held=null,selectedRun=null
window.liveActivity=state=>window.scopeLiveActivity(state,q('#all-sources').checked)
const studioTime=e=>typeof e?.time==='number'?e.time*1000:Date.parse(e?.time)||0
// Search and download belong to the log tab. The bar survives live redraws.
const logBar=document.createElement('div'),logSearch=document.createElement('input'),logSave=document.createElement('button')
logBar.className='log-tools'
logSearch.placeholder='Tìm trong nhật ký…'
logSearch.setAttribute('aria-label','Tìm trong nhật ký')
logSearch.oninput=()=>viewTab('logs')
logSave.textContent='Tải nhật ký'
logSave.onclick=()=>downloadLog([...q('#alternate').querySelectorAll('.milestone')].map(row=>row.textContent).join('\n'))
function downloadLog(text){
 const link=document.createElement('a')
 link.href=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}))
 link.download='CodeBranch-log.txt';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000)
}
logBar.append(logSearch,logSave)
function viewTab(view){
 activeView=view
 const alternate=q('#alternate')
 const graph=view==='graph'||mode!=='stream'
 alternate.hidden=graph
 root.classList.toggle('panel-open',!graph)
 if(!graph)setJournal(false)
 displayLayer()
 root.querySelectorAll('[data-view]').forEach(b=>b.classList.toggle('on',b.dataset.view===view))
 if(graph)return
 const typing=document.activeElement===logSearch
 alternate.replaceChildren()
 if(view==='logs'){alternate.append(logBar);if(typing)logSearch.focus()}
 const term=view==='logs'?logSearch.value.trim().toLowerCase():''
 const items=all[0]?.items||[]
 const visible=items.filter(e=>view==='tests'?e.test||Number.isInteger(e.exit)||e.failed:view==='files'?e.file:true)
 if(view==='tests'){
   const scope=document.createElement('p')
   scope.className='journal-scope'
   scope.textContent=archived?.review?'Kết quả của '+archived.review.agent+' · Lượt '+archived.review.turn.slice(-8):
    'Kết quả của luồng đang xem. Chọn một prompt trong Chat để đối chiếu riêng.'
   alternate.append(scope)
 }
 if(view==='timeline')visible.sort((a,b)=>a.runtime?a.order-b.order:studioTime(a)-studioTime(b))
 for(const e of visible){
   const info=window.explainActivity(e)
   const button=document.createElement('button')
   button.className='milestone '+info.tone
   button.textContent=view==='files'?e.file+' · '+(e.fn||info.heading):
     info.time+' · '+info.actor+' · '+info.heading+' · '+info.status+(view==='logs'&&info.text?' · '+info.text:'')
   if(term&&!button.textContent.toLowerCase().includes(term))continue
   // Keep the plain text for search and copying, show it as aligned columns.
   if(view==='timeline'||view==='tests'){
     button.classList.add('row')
     button.replaceChildren(...[['time',info.time],['strong',info.heading],['small',info.actor],['em',info.status]].map(([tag,text])=>{
       const part=document.createElement(tag);part.textContent=text;return part
     }))
   }
   button.onclick=()=>chooseLayer(view==='files'?3:1,e)
   alternate.append(button)
 }
 if(!alternate.querySelector('.milestone'))alternate.append(term?'Không có dòng nhật ký khớp.':'Chưa có dữ liệu cho mục này.')
}
function runControls(e,items,info){
 const group=e?.task?taskItems(items,e):items
 const start=e?.started?{time:e.started}:group.find(a=>a.lifecycle==='task_started'&&a.agent===e?.agent)
 const end=group.find(a=>a.agent===e?.agent&&(a.lifecycle==='task_complete'||a.lifecycle==='turn_aborted'))
 const elapsed=start?Math.max(0,Math.floor((studioTime(end)||Date.now())/1000-studioTime(start)/1000)):null
 const state=q('#run-state')
 state.textContent=frozen?'Tạm dừng theo dõi':!tracking?'Xem thủ công':archived?.review?'Theo prompt':archived?'Xem lịch sử':'Tự theo dõi'
 state.className='muted'
 state.dataset.live=String(tracking&&!archived&&!frozen)
 const clock=q('#run-clock')
 state.hidden=false
 clock.hidden=!e?.runtime
 clock.title='Thời gian lượt này đã chạy'
 clock.textContent=elapsed!==null&&elapsed<86400?new Date(elapsed*1000).toISOString().slice(11,19):info.time||'—'
 const minutes=Math.floor(elapsed/60)
 const took=end&&elapsed!==null&&elapsed<86400?' · '+[minutes>=60&&Math.floor(minutes/60)+' giờ',minutes%60&&minutes%60+' phút',minutes<60&&elapsed%60+' giây'].filter(Boolean).join(' '):''
 const main=archived?.events.find(a=>a.document)||archived?.changes[0]||e
 const heading=end&&!archived&&!e?.runtime?
   (end.lifecycle==='turn_aborted'?'Đã dừng lượt':'Đã kết thúc lượt')+' · '+project.root.split(/[\\/]/).at(-1):
   main?window.runTitle(main):project.root.split(/[\\/]/).at(-1)
 if(e?.runtime){
   const complete=items.some(a=>a.finished)
   state.textContent=complete?'Đã ghi':'Đang theo dõi'
   state.hidden=false
   q('#run-clock').textContent=info.time
   runHeading={title:heading,status:info.actor+' · '+items.length+' lời gọi · '+new Set(items.map(a=>a.file)).size+' tệp'}
   paintHeading()
   return
 }
 const outside=archived?.events.filter(a=>a.outside).length||0
 runHeading={title:heading,status:archived?info.actor+' · '+(archived.events.length-outside)+' mốc trong dự án'+(outside?' · '+outside+' mốc ngoài dự án':'')+took:info.actor+' · '+group.filter(a=>!a.lifecycle).length+' hoạt động'+took}
 paintHeading()
 if(!archived?.review&&!businessStep&&!shownFlow)q('.status').title=info.text
}
function pauseTracking(){
 if(frozen){frozen=false;signature='';if(held)window.syncTrace(held)}
 q('#track').click()
 if(tracking)selectedRun=null
}
q('#pause-flow').onclick=()=>{if(q('#prefs').open)q('#prefs').close();pauseTracking()}
q('#stop-flow').onclick=()=>{
 if(q('#prefs').open)q('#prefs').close()
 if(frozen){pauseTracking();return}
 frozen=true;suspend()
}
q('#settings').onclick=q('#more-flow').onclick=()=>{
 const context=q('#run-context-details')
 const overview=layerHost.querySelector('.unified-map')
 const summary=q('#trace-summary')
 context.textContent=overview||getComputedStyle(summary).display==='none'?summary.title||summary.textContent:''
 context.hidden=!context.textContent
 q('#prefs').showModal()
}
q('#pref-reset').onclick=()=>{
 for(const el of q('#prefs').querySelectorAll('input[type=checkbox]')){
   if(el.checked!==el.defaultChecked){el.checked=el.defaultChecked;el.dispatchEvent(new Event('change'))}
 }
}
for(const id of ['motion','mini','tools'])q('#'+id).onchange=e=>root.classList.toggle('opt-'+id,id==='tools'?e.target.checked:!e.target.checked)
q('#all-sources').onchange=()=>{
 if(!held||archived||frozen)return
 pinned=null
 signature=''
 window.syncTrace(held)
 if(mode==='stream')explainStep(null,true)
 journalState={events:stream.events,changes:stream.changes}
 renderJournal()
}
root.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>{
 if(['tests','timeline','files','logs'].includes(b.dataset.view)&&!all[0]?.items?.some(e=>e.runtime)){
   openResults(b.dataset.view==='tests'?'summary':b.dataset.view)
   return
 }
 viewTab(activeView===b.dataset.view?'graph':b.dataset.view)
})
const sideGrip=q('#side-grip'), workspace=q('main')
let preferredWidth=320, changedWidth=false
function layoutSide(){
 const max=Math.max(260,Math.min(800,workspace.clientWidth-470))
 const size=Math.min(preferredWidth,max)
 workspace.style.setProperty('--side-width',size+'px')
 sideGrip.setAttribute('aria-valuemin',260)
 sideGrip.setAttribute('aria-valuemax',max)
 sideGrip.setAttribute('aria-valuenow',size)
}
function observeLayout(element,layout){
 let frame=0
 new ResizeObserver(()=>{
   if(!frame)frame=requestAnimationFrame(()=>{frame=0;layout()})
 }).observe(element)
}
observeLayout(workspace,layoutSide)
if(window.codeBranchDesktop)window.addEventListener('pywebviewready',async()=>{
 const saved=await window.pywebview.api.sidebar_width()
 if(!changedWidth){preferredWidth=saved;layoutSide()}
},{once:true})
function setSideWidth(width,save=true){
 changedWidth=true
 preferredWidth=Math.max(260,Math.min(Math.round(width),Number(sideGrip.getAttribute('aria-valuemax'))))
 layoutSide()
 if(save&&window.codeBranchDesktop)window.pywebview.api.sidebar_width(preferredWidth)
}
sideGrip.onpointerdown=e=>{
 if(e.button!==0)return
 const start=e.clientX,width=Number(sideGrip.getAttribute('aria-valuenow'))
 sideGrip.setPointerCapture(e.pointerId)
 sideGrip.onpointermove=move=>setSideWidth(width+start-move.clientX,false)
 sideGrip.onlostpointercapture=()=>{
   sideGrip.onpointermove=null
   if(changedWidth)setSideWidth(preferredWidth)
 }
}
sideGrip.ondblclick=()=>setSideWidth(320)
sideGrip.onkeydown=e=>{
 const delta={ArrowLeft:16,ArrowRight:-16}[e.key]
 if(!delta)return
 e.preventDefault()
 setSideWidth(Number(sideGrip.getAttribute('aria-valuenow'))+delta)
}
const chatGrip=q('#chat-grip')
let chatWidth=0,chatWidthChanged=false
function maxChatWidth(){
 return Math.max(280,Math.min(800,workspace.clientWidth-(window.innerWidth<=1000?80:420)))
}
function layoutChat(){
 const narrow=window.innerWidth<=1000
 const max=maxChatWidth()
 const initial=narrow?380:Math.min(470,Math.max(300,Math.round(window.innerWidth*.27)))
 const width=Math.min(max,chatWidth||initial)
 workspace.style.setProperty('--preferred-chat-width',width+'px')
 chatGrip.setAttribute('aria-valuemin',280)
 chatGrip.setAttribute('aria-valuemax',max)
 chatGrip.setAttribute('aria-valuenow',width)
}
observeLayout(workspace,layoutChat)
if(window.codeBranchDesktop)window.addEventListener('pywebviewready',async()=>{
 const saved=await window.pywebview.api.chat_width()
 if(!chatWidthChanged){chatWidth=saved;layoutChat()}
},{once:true})
function resizeChat(next,save=true){
 chatWidthChanged=true
 chatWidth=next===null?0:Math.max(280,Math.min(Math.round(next),maxChatWidth()))
 layoutChat()
 if(save&&window.codeBranchDesktop)window.pywebview.api.chat_width(chatWidth)
}
chatGrip.onpointerdown=e=>{
 if(e.button!==0||!e.isPrimary)return
 e.preventDefault()
 const x=e.clientX,width=q('#codex-chat').offsetWidth
 chatGrip.setPointerCapture(e.pointerId)
 chatGrip.onpointermove=move=>resizeChat(width+x-move.clientX,false)
 chatGrip.onlostpointercapture=()=>{
   chatGrip.onpointermove=null
   if(chatWidthChanged&&window.codeBranchDesktop)window.pywebview.api.chat_width(chatWidth)
 }
}
chatGrip.ondblclick=()=>resizeChat(null)
chatGrip.onkeydown=e=>{
 if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return
 e.preventDefault()
 const width=q('#codex-chat').offsetWidth
 resizeChat(e.key==='Home'?280:e.key==='End'?800:width+(e.key==='ArrowLeft'?16:-16))
}
const grip=q('#panel-grip')
function resizePanel(height){
 const max=Math.floor(q('.canvas').clientHeight*.65)
 const size=Math.min(max,Math.max(88,height))
 q('#alternate').style.height=size+'px'
 grip.setAttribute('aria-valuenow',size)
 grip.setAttribute('aria-valuemin',88)
 grip.setAttribute('aria-valuemax',max)
}
grip.onpointerdown=e=>{
 grip.setPointerCapture(e.pointerId)
 const start=e.clientY,h=q('#alternate').offsetHeight
 grip.onpointermove=move=>resizePanel(h+start-move.clientY)
}
grip.onlostpointercapture=()=>grip.onpointermove=null
grip.onkeydown=e=>{
 if(!['ArrowUp','ArrowDown'].includes(e.key))return
 e.preventDefault()
 resizePanel(q('#alternate').offsetHeight+(e.key==='ArrowUp'?24:-24))
}
q('#more-runs').onclick=()=>{q('#history-list').classList.toggle('expanded');renderHistory();q('#more-runs').textContent=q('#history-list').classList.contains('expanded')?'Thu gọn ↑':'Xem tất cả →'}
q('#alerts').onclick=()=>openResults('tests',true)
q('#full-log').onclick=()=>root.classList.toggle('large-log')
let pinned=null,readingKey=''
function traceDetail(node,showPanel=true){
 suspend()
 if(node.event&&!node.summaryTab){
   if(layerFocus!==node.event)q('#trace-match').replaceChildren()
   layerFocus=node.event
   selectionPath=node.event.runtime?null:node.routeFile||null
   if(layer===1&&node.event.runtime&&!node.id){
     if(!all.some(n=>n.event===node.event)){folds.clear();canvas.reset();drawTrace();fit()}
     const target=all.find(n=>n.event===node.event)
     if(target&&(target.y*z+y<0||target.y*z+y>f.clientHeight-90))focusTrace(target)
   }
   originEvent=null
   displayLayer()
 }
 root.querySelectorAll('.react-flow__node').forEach(el=>{
   const n=all.find(n=>n.id===el.getAttribute('data-id'))
   el.classList.toggle('picked',!!n&&(node.id?n.id===node.id:!!node.event&&n.event===node.event&&
     (node.event.runtime||n.routeFile===node.routeFile||!n.routeFile&&!node.event.patchFiles?.length)))
 })
 pinned=node
 focusKey=node.kind==='agent'?node.id:node.parent
 explainStep(node,true)
 if(showPanel)setInspector(layer===1&&!!node.event&&!node.summaryTab)
}
function explainStep(node,force=false){
 if(mode!=='stream')return
 const items=node?.items||all[0]?.items||[]
 const lastEvent=items[0]
 const e=node?.event||(lastEvent?.lifecycle==='task_complete'?items.find(a=>!a.lifecycle&&a.task===lastEvent.task):null)||lastEvent
 const key=JSON.stringify([node?.id,node?.routeFile,e,items.slice(0,8).map(a=>[a.id,a.time,a.exit,a.state]),tracking])
 if(!force&&key===readingKey&&!panel.hidden)return
 readingKey=key
 const detailEvent=node?.routeFile&&node.routeFile!==e?.file?{...e,file:node.routeFile}:e
 const info=window.explainPart(node?.kind,items,detailEvent,node)
 panel.hidden=false
 panel.replaceChildren()
 function add(parent,tag,text,cls,click){
   const el=document.createElement(tag)
   if(cls)el.className=cls
   if(text)el.textContent=text
   if(click)el.onclick=click
   parent.append(el)
   return el
 }
 const activeFile=node?.routeFile||e?.file
 const card=add(panel,'section','','insight step-detail')
 const bar=add(card,'div','','insight-top')
 add(bar,'b',e?.runtime?'Lời gọi #'+e.order:'Chi tiết hoạt động')
 const close=add(bar,'button','×','more-info',()=>setInspector(false))
 close.type='button'
 close.setAttribute('aria-label','Đóng chi tiết hoạt động')
 runControls(e,items,info)
 add(bar,'span',e?.run?'#'+e.run.slice(-6):'','task-id')
 const story=add(card,'section','','story '+info.tone)
 if(e&&!node?.summaryTab)story.style.setProperty('--accent',window.stepLook(e)[1])
 add(story,'h3',e?.document&&!node?.summaryTab?'Bổ sung tài liệu':info.heading)
 const paragraph=add(story,'p','','meaning')
 const offset=info.highlight?info.text.indexOf(info.highlight):-1
 if(offset<0)paragraph.textContent=info.text
 else{
   paragraph.append(info.text.slice(0,offset))
   add(paragraph,'mark',info.highlight)
   paragraph.append(info.text.slice(offset+info.highlight.length))
 }
 if(!node?.summaryTab&&e&&layer!==3)add(story,'button','Truy tới mã nguồn','more-info',()=>chooseLayer(3,e))
 if(e?.runtime&&!node?.summaryTab){
   const fn=functionsByFile.get(e.file)?.find(n=>n.row[1]===e.fn&&n.row[2]===e.line)
   if(fn&&window.codeBranchDesktop&&layer!==3){
     const source=add(story,'details','','runtime-code')
     add(source,'summary','Mã hiện tại · '+e.fn+'()')
     source.ontoggle=async()=>{
       if(!source.open||source.querySelector('pre'))return
       const pre=add(source,'pre','Đang đọc…')
       try{
         const code=await window.pywebview.api.indexed_code(index.version,rows.indexOf(fn.row))
         pre.textContent=code||'Không có mã Python tương ứng trong chỉ mục.'
       }catch{pre.textContent='Không đọc được mã hiện tại.'}
     }
   }
   const jump=(target,caption)=>{
     const btn=add(story,'button',caption,'call-link',()=>traceDetail({event:target}))
     btn.title=target.file+' · '+target.line
   }
   const parent=items.find(item=>item.id===e.parentCall)
   if(parent){
     add(story,'b','Được gọi từ','detail-heading')
     jump(parent,'#'+parent.order+' · '+parent.fn+'() · '+parent.file.split('/').at(-1)+(e.callerLine?' dòng '+e.callerLine:''))
   }
   add(story,'b','Tham số thực tế · '+e.arguments.length,'detail-heading')
   for(const arg of e.arguments){
     const line=add(story,'div','','runtime-arg')
     add(line,'code',arg.name)
     add(line,'strong',arg.value.replace(/^(\d{4}-\d\d-\d\d)T/,'$1 '))
   }
   add(story,'b',e.failed?'Ngoại lệ':'Kết quả trả về','detail-heading')
   add(story,'code',e.result??e.state,'runtime-result')
   const children=items.filter(item=>item.parentCall===e.id).sort((a,b)=>a.order-b.order)
   if(children.length)add(story,'b','Gọi tiếp · '+children.length,'detail-heading')
   for(const child of children)jump(child,'#'+child.order+' · '+child.fn+'() → '+child.file.split('/').at(-1))
   if(items.some(a=>a.limited))add(story,'p','Đã tới giới hạn ghi. Một số lời gọi có thể bị thiếu.')
 }else if(e&&!node?.summaryTab){

   if(e.document&&e.facts?.length){
     add(story,'b','Nội dung được ghi thêm','detail-heading')
     const list=add(story,'ul','','change-facts')
     for(const fact of e.facts)add(list,'li',fact)
   }
   const contract=e.contract?.after||e.contract?.before
   if(!contract&&activeFile&&!e.outside&&!e.action){
     const related=(all[0]?.items||[]).filter(item=>item.action&&item.contract&&
       (item.contract.before||item.contract.after)&&
       item.agent===e.agent&&!item.ambiguous&&item.run===e.run&&!!e.task&&item.task===e.task&&
       (project.prefix||'')+item.file===activeFile.replace(/^\.\//,''))
     if(related.length){
       add(story,'b','Hàm thay đổi trong cùng lượt','detail-heading')
       for(const revision of related){
         add(story,'button',revision.name+'() · '+window.explainActivity(revision).time,'more-info',()=>traceDetail({event:revision}))
       }
     }else if(/sửa|ghi tệp/i.test(e.label||'')){
       add(story,'p','Chưa có bản lưu hàm trước và sau cho tệp này.','call-note')
     }
   }
   if(contract){
     const block=add(story,'section','','contract')
     add(block,'small',e.action==='Xóa'?'Hàm đã xóa':'Tên hàm')
     add(block,'code',contract.name+'()','fn-name')
     if(e.action==='Sửa'&&(!e.contract.before||!e.contract.after))add(block,'div',e.contract.before?'Chỉ có bản trước khi sửa':'Chỉ có bản sau khi sửa','call-note')
     const old=e.contract.before?.params||[],current=e.contract.after?.params||[]
     const params=[...current,...old.filter(p=>!current.some(v=>v.name===p.name))]
     const describe=p=>[p.type,p.default?'mặc định '+p.default:'',p.kind,p.dependency?'từ '+p.dependency:''].filter(Boolean).join(' · ')
     add(block,'small','Đầu vào · '+contract.params.length)
     for(const p of params){
       const prev=old.find(v=>v.name===p.name)
       const removed=!current.includes(p)
       const moved=prev&&old.indexOf(prev)!==current.indexOf(p)
       const state=removed&&(!e.contract.after&&e.action!=='Xóa')?'':removed?'Bỏ':!prev?(e.contract.before||e.action==='Thêm'?'Thêm':''):describe(prev)!==describe(p)?'Đổi':moved?'Đổi vị trí':''
       const row=add(block,'div','',state==='Bỏ'?'arg removed':state?'arg changed':'arg')
       add(row,'code',p.name)
       if(p.type)add(row,'span',p.type)
       if(state)add(row,'b',state)
       if(prev&&state==='Đổi'){
         add(row,'small','Trước · '+(describe(prev)||'chưa khai báo'))
         add(row,'small','Sau · '+(describe(p)||'chưa khai báo'))
       }
       if(state==='Đổi vị trí')add(row,'small',(old.indexOf(prev)+1)+' → '+(current.indexOf(p)+1))
       const extra=[p.default?'Mặc định '+p.default:'',p.kind,p.dependency?'Từ '+p.dependency:''].filter(Boolean)
       if(extra.length&&state!=='Đổi')add(row,'small',extra.join(' · '))
     }
     const {before,after}=e.contract
     const output=c=>c?.output||c?.returns?.join(' / ')||'Chưa xác định'
     add(block,'small',contract.output?'Kiểu trả về':'Giá trị trả về')
     if(before&&after&&output(before)!==output(after)){
       add(block,'div','Trước · '+output(before),'old-output')
       add(block,'div','Sau · '+output(after),'new-output')
     }else add(block,'code',output(contract))
     add(block,'small','Lời gọi trong mã')
     const key=c=>JSON.stringify([c.name,c.args])
     const previous=new Map((before?.calls||[]).map(c=>[key(c),c]))
     const next=new Map((after?.calls||[]).map(c=>[key(c),c]))
     const lines=[...new Map([...previous,...next])].sort(([a],[b])=>Number(previous.has(a)&&next.has(a))-Number(previous.has(b)&&next.has(b)))
     if(!lines.length)add(block,'span','Không tìm thấy lời gọi trực tiếp.','call-note')
     let host=block
     for(const [index,[id,call]] of lines.entries()){
       if(index===4){
         host=add(block,'details','','extra-calls')
         add(host,'summary','Xem thêm '+(lines.length-4)+' lời gọi')
       }
       const changedArgs=before&&after&&before.calls?.some(c=>c.name===call.name)&&after.calls?.some(c=>c.name===call.name)
       const status=before&&after?(!previous.has(id)?(changedArgs?'Sau':'Thêm'):!next.has(id)?(changedArgs?'Trước':'Bỏ'):''):''
       const line=add(host,'div','','transfer'+(['Bỏ','Trước'].includes(status)?' removed':status?' added':''))
       if(status)add(line,'b',status+' ')
       add(line,'code',call.name+'('+call.args.join(', ')+')')
     }
     if(e.inputs)for(const [label,desc] of e.inputs.filter(([key])=>!['Thêm','Giữ nguyên','Khi gọi'].includes(key))){
       const row=add(story,'div','','param-change')
       add(row,'b',label)
       add(row,'span',desc)
     }
   }else if(e.action||e.inputs){
     const args=e.inputs||window.argumentChanges(e)
     add(story,'b',e.fn?'Tham số của '+e.fn:e.inputs?'Điểm thay đổi':'Tham số của '+e.name,'detail-heading')
     if(!args.length)add(story,'p','Lượt này không lưu đủ khai báo để so sánh tham số.','meaning')
     for(const [label,desc] of args){
       const row=add(story,'div','','param-change')
       add(row,'b',label)
       add(row,'span',desc)
     }
   }
   if(!e.document&&!e.action&&!e.inputs)add(story,'b',info.result,'outcome-label')
 }
 if(e?.proof)add(card,'p',e.proof,'verified')
 const prior=items.slice(items.indexOf(e)+1).find(a=>!a.lifecycle&&a.agent===e?.agent&&a.task===e?.task&&(a.file||a.test||a.action))
 if(!e?.runtime&&!e?.inputs&&!e?.document&&!e?.action&&!node?.summaryTab&&prior&&prior!==e){
   const previous=window.explainActivity(prior)
   add(card,'p','Trước đó · '+previous.heading+' · '+previous.status,'before-step')
 }
 if(e?.action&&e.reasons?.length>1)add(card,'p',e.reasons.slice(1,3).join(' '),'meaning')
 const meta=add(card,'details','','run-meta')
 add(meta,'summary','Thông tin lượt chạy')
 const line=(name,value,cls)=>{
   const row=add(meta,'div','','fact')
   add(row,'span',name)
   add(row,'b',value,cls)
 }
 if(!e?.action)line('Trạng thái',info.status,info.tone)
 line(e?.runtime?'Môi trường':'Agent',info.actor==='Chưa rõ nguồn'?'Chưa xác định':info.actor.split(' › ').at(-1))
 if(info.actor.includes(' › '))line('Agent giao việc',info.actor.split(' › ').slice(0,-1).join(' › '))
 if(info.time)line('Thời điểm',info.time)
 if(e?.model)line('Model',e.model)
 if(Number.isInteger(e?.sessionTokens))line('Token cả phiên',e.sessionTokens.toLocaleString('vi-VN'))
 if(activeFile){
   const path=(e.action&&!e.review?project.prefix:'')+activeFile.replace(/^\.\//,'')
   const file=add(card,'button',path.split('/').at(-1)+' ↗','file-link',()=>window.findFile(path))
   story.prepend(file)
   file.title=path
   file.disabled=!project.files.some(([p])=>p===path)
 }
 if(e?.action){
   if(e.diff)diffSummary(card,e)
   if(e.review)add(card,'button','Xem mã của lượt','more-info',()=>chooseLayer(3,e))
   else if(e.action!=='Xóa')add(card,'button','Xem luồng gọi hàm','more-info',()=>window.openTimelineEdit(e))
 }
 if(node?.folder)add(card,'button',node.open?'Thu gọn nhánh':'Mở nhánh','more-info',()=>{
    folds.set(node.name,node.open)
    anchoredTrace(Math.max(1,level),node.id)
    traceDetail(all.find(n=>n.id===node.id)||node)
 })
 if(!tracking)add(card,'button',archived?'Về trực tiếp':'Theo dõi tiếp','more-info',pauseTracking)

 panel.scrollTop=0
}
let archived=null,requestNumber=0
function restoreLive(){
 ++requestNumber
 archived=null;selectedRun=null;frozen=false;layer=0;layerFocus=null;selectionPath=originEvent=businessStep=runtimeFlow=null
 setInspector(false)
 q('.journal-head b').textContent='Lần sửa mã'
 if(held)stream=window.liveActivity(held)
 previous=''
 journalState={changes:stream.changes,events:stream.events}
 renderJournal();renderRuns()
}
async function openRun(id,button,from=null,requestedLayer=1,summary=false){
 const token=++comparisonToken
 window.closeAudit?.()
 const request=++requestNumber
 try{
   let data=await get('/api/history/'+project.key+'/'+id)
   if(request!==requestNumber||data.project!==project.key)return
   if(!data.events.some(e=>e.runtime)){
     const items=[...data.events,...data.changes].sort((a,b)=>Number(b.time)-Number(a.time))
     const safe=items.filter(e=>e.run===id&&e.task&&!e.outside&&!e.ambiguous)
     const tasks=[...new Set(safe.map(e=>e.task))]
     const sources=[...new Set(safe.map(e=>e.agent?.startsWith('Codex')?'codex':e.agent?.startsWith('Claude Code')?'claude':e.agent?.startsWith('Antigravity')?'antigravity':null))]
     const source=sources.length===1?sources[0]:null
     const task=tasks.length===1?tasks[0]:null
     const api=window.pywebview?.api
     const candidates=(summary?await comparisonIndex:[]).filter(s=>s.run===id&&source===s.source&&task?.endsWith(s.turn))
     const entry=candidates.length===1?candidates[0]:null
     const record=entry?await api.saved_comparisons(data.project,entry.id).catch(()=>null):null
     if(token!==comparisonToken||request!==requestNumber||data.project!==project.key||selecting||reloading||!root.isConnected)return
     if(record?.result&&record.scope?.[0]===data.project&&record.scope[3]===source&&record.scope[2]===task)
       data.comparison=record
     if(task&&source&&api?.history_evidence)
       data.evidence=api.history_evidence(data.project,id,task,source).catch(()=>null)
     const valid=()=>token===comparisonToken&&request===requestNumber&&data.project===project.key&&!selecting&&!reloading&&root.isConnected
     if(!summary){
       const proof=await data.evidence
       if(!valid())return
       data=window.observations.reconcileTurn(data,id,proof)
     }else{
     window.openAudit({index,prefix:project.prefix,selection:{project:data.project},valid,tab:5,history:{
       id,page:'compare',items,actor:data.agents.join(', '),downloadLog,prefix:project.prefix,
       record:data.comparison,evidence:data.evidence,
       show(view,item){if(valid())openRun(id,button,item||null,item?1:0,false)}
     }})
     return
     }
   }
   window.closePromptReview?.()
   q('#trace-match').replaceChildren()
   selectionPath=originEvent=businessStep=runtimeFlow=null
   selectedRun=id;archived=data;frozen=false;level=1;layer=data.events[0]?.runtime?0:requestedLayer;layerFocus=null
   suspend();folds.clear();canvas.reset()
   if(mode!=='stream')switchTo('stream')
   setInspector(false)
   setJournal(false)
   viewTab('graph');drawTrace()
   fit()
   const items=all[0].items
   const exact=from?.run===id&&items.find(e=>window.observations.observationKey(e)===window.observations.observationKey(from))
   const matched=from&&!exact?matchingCalls(from,items,project.prefix):[]
   const event=exact||(matched.length===1?matched[0]:items.filter(a=>a.runtime&&a.fn==='read_rows').at(-1)||items.find(a=>a.runtime&&a.crossFile)||items.find(a=>a.contract&&a.order===0)||items.find(a=>a.document)||items.find(a=>a.action)||window.keySteps(items).at(-1)||items.find(a=>!a.lifecycle)||items[0])
   traceDetail({items,event},false)
   if(from&&!exact){
     chooseLayer(matched.length===1?requestedLayer:1,event)
     const call=from.runtime?from:matched[0]
     const parent=call?.parentCall!=null&&items.find(e=>e.runtime&&e.run===call.run&&e.id===call.parentCall)
     const path=parent?parent.fn+' → '+call.fn:call?.qualified
     q('#trace-match').textContent=matched.length===1?'Đã ghi nhận '+path+' · Khớp phiên bản tệp':matched.length?'Nhiều vị trí khớp · Chọn bên dưới':'Chỉ liên kết tác vụ · Chưa khớp hàm'
     if(matched.length>1){
       const picker=document.createElement('select')
       picker.setAttribute('aria-label','Chọn vị trí khớp')
       picker.add(new Option('Chọn vị trí…',''))
       matched.forEach((e,i)=>picker.add(new Option((e.fn||e.name)+' · '+(e.order?'#'+e.order:window.explainActivity(e).time),String(i))))
       picker.onchange=()=>{if(picker.value)chooseLayer(requestedLayer,matched[Number(picker.value)])}
       q('#trace-match').append(picker)
     }
   }
   requestAnimationFrame(()=>{
     q('#history-list .chosen')?.scrollIntoView({block:'nearest'})
     const target=all.find(n=>n.event===event)
     if(target)root.querySelectorAll('.react-flow__node').forEach(el=>el.classList.toggle('picked',el.getAttribute('data-id')===target.id))
   })
   journalState=data;renderJournal();renderRuns()
   q('.journal-head b').textContent='Lần sửa trong lượt đã lưu'
   recentChanges=data.changes;recentEvents=data.events

 }catch(err){
   button.title='Không tải được lượt đã lưu'
   q('.status').textContent='Không đọc được lượt đã lưu cho dự án này.'
 }
}
function openResults(page='summary',errorsOnly=false){
 if(mode!=='stream')switchTo('stream')
 if(!errorsOnly&&page!=='logs'&&page!=='timeline'&&window.showPromptResults?.(page))return
 const items=all[0]?.items||[]
 if(items.some(e=>e.runtime)){viewTab(page==='summary'?'tests':page);return}
 if(activeView!=='graph')viewTab('graph')
 const request=requestNumber,data=archived,id=selectedRun,key=project.key
 const valid=()=>request===requestNumber&&archived===data&&selectedRun===id&&
   mode==='stream'&&project.key===key&&activeView==='graph'
 const actor=[...new Set(items.map(e=>window.explainActivity(e).actor))].join(', ')
 window.openAudit({index,prefix:project.prefix,selection:{project:key},tab:5,valid,history:{id,page,errorsOnly,items,actor,downloadLog,prefix:project.prefix,record:data?.comparison,evidence:data?.evidence,
   show(view,item){
     if(valid()&&item&&all[0]?.items.includes(item))chooseLayer(1,item)
   }}})
}
function historySearchText(value){
 return String(value??'').toLowerCase().replaceAll('\\','/')
}
function renderHistory(){
 const list=q('#history-list'),query=historySearchText(q('#run-search').value.trim())
 const context=q('#history-context')
 context.hidden=!query
 const watching=selectedRun||layerFocus?.run
 context.textContent='Đang xem '+(watching?'#'+watching.slice(-6):'hoạt động hiện tại')+' · Kết quả tìm kiếm bên dưới'
 const entries=stream.runs||[]
 const frag=document.createDocumentFragment()
 const full=query||list.classList.contains('expanded')
 for(const {id,event:e,stamp,changedFiles=[]} of entries){
   if(!full&&frag.childNodes.length>=40&&id!==selectedRun)continue
   const info=window.explainActivity(e)
   if(!query&&id!==selectedRun&&!list.classList.contains('expanded')&&e.lifecycle&&!e.failed&&entries.some(r=>!r.event.lifecycle))continue
   const found=query?changedFiles.filter(path=>historySearchText(path).includes(query)):[]
   if(!found.length&&![id,window.runTitle(e),info.actor,info.heading,e.file].some(value=>historySearchText(value).includes(query)))continue
   const b=document.createElement('button')
   const title=document.createElement('b'),sub=document.createElement('small')
   const when=new Date(stamp*1000)
   title.textContent=window.runTitle(e)
   b.className=info.tone+(id===selectedRun?' chosen':'')
   sub.textContent=info.actor+' · #'+id.slice(-6)+' · '+when.toLocaleDateString('vi-VN',{day:'2-digit',month:'2-digit'})+' '+info.time
   b.title='#'+id.slice(-6)+' · '+info.actor+' · '+info.heading+' · '+when.toLocaleString('vi-VN')
   b.setAttribute('aria-label',b.title)
   b.append(title,sub)
   if(found.length){
     const match=document.createElement('small')
     match.textContent=found[0]+(found.length>1?' · +'+(found.length-1)+' tệp':'')
     match.title=found.join('\n')
     b.append(match)
     b.setAttribute('aria-label',b.title+' · '+match.textContent)
   }
   b.onclick=()=>openRun(id,b,null,1,true)
   frag.append(b)
 }
 if(full&&project.key===comparisonProject){
   const runIds=new Set(entries.map(entry=>entry.id))
   for(const item of comparisonEntries){
     const found=query?(item.changedFiles||[]).filter(path=>historySearchText(path).includes(query)):[]
     if(runIds.has(item.run)||!found.length&&![item.title,item.source,item.turn,item.run].some(value=>historySearchText(value).includes(query)))continue
     const button=document.createElement('button')
     const title=document.createElement('b'),sub=document.createElement('small')
     title.textContent=item.title
     sub.textContent=item.source+' · '+item.turn+' · '+(found[0]||'Bản đối chiếu đã lưu')
     button.title=item.title+' · '+sub.textContent
     button.append(title,sub)
     button.onclick=()=>openArchivedComparison(item)
     frag.append(button)
   }
 }
 if(!frag.childNodes.length)frag.append(stream.runs===null?'Không lưu được lịch sử.':query?'Không tìm thấy lượt phù hợp.':'Chưa có lượt đã lưu.')
 list.replaceChildren(frag)
}
function focusTrace(node){
 if(mode!=='stream')return
 const pos=canvas.position(node.id)||node

 x=f.clientWidth/2-(pos.x+(node.width||216)/2)*z
 y=f.clientHeight/2-(pos.y+32)*z
 canvas.move(x,y,z,matchMedia('(prefers-reduced-motion: reduce)').matches?0:320)
 q('#fit').textContent=Math.round(z*100)+'%'
}
function drawTrace(){
 const data=archived?{...archived,events:archived.events.filter(e=>!e.outside),replay:true}:stream
 const items=[...data.events,...data.changes].sort((a,b)=>studioTime(b)-studioTime(a)||(b.order||0)-(a.order||0))
 if(!archived||layerFocus)layerFocus=syncObservation(items,layerFocus,tracking&&!archived)
 if(!archived&&!tracking&&layerFocus&&!layerFocus.staticOnly&&!items.includes(layerFocus)&&all[0]?.items){
   updateContext(items)
   renderHistory()
   return
 }
 if(tracking&&!archived){selectionPath=originEvent=null;q('#trace-match').replaceChildren()}
 all=window.activityTree({...data,selection:layerFocus,studio:true,viewportWidth:f.clientWidth},level,folds)
 if(activeView!=='graph')viewTab(activeView)
 W=Math.max(...all.map(n=>n.x+(n.width|| (n.event?.runtime?314:216))))
 H=Math.max(...all.map(n=>n.y))+64
 for(const n of all){
   n.click=()=>traceDetail(n)
   if(!n.canExpand&&!n.fileBranch&&!n.callBranch)continue
   n.toggleLabel=n.expanded?'Thu gọn':n.canExpand?'Xem tất cả':n.fileBranch?'Xem tệp':'Mở '+n.children.length+' nhánh'
   n.toggle=()=>{
     suspend()
     if(n.callBranch)folds.set(n.id,n.expanded)
     else folds.set(n.id+(n.fileBranch?'/files':'/all'),!n.expanded)
     const pos=canvas.position(n.id)||n
     canvas.reset()
     drawTrace()
     const next=all.find(item=>item.id===n.id)
     if(next){
       const selected=all.find(item=>pinned?.id?item.id===pinned.id:
         pinned?.event&&item.event===pinned.event&&item.routeFile===pinned.routeFile)
       if(pinned)traceDetail(selected||next,false)
       x+=(pos.x-next.x)*z
       y+=(pos.y-next.y)*z
       if(W*z<=f.clientWidth)x=(f.clientWidth-W*z)/2
       render()
     }
   }
 }
 canvas.draw(all)
 displayLayer()
 const selected=layerFocus
 if(selected&&layer===1)requestAnimationFrame(()=>{
   if(selected!==layerFocus)return
   const ids=new Set(all.filter(n=>n.event===selected&&(selectionPath?n.routeFile===selectionPath:!n.routeFile)).map(n=>n.id))
   root.querySelectorAll('.react-flow__node').forEach(el=>el.classList.toggle('picked',ids.has(el.getAttribute('data-id'))))
 })
 if(layerFocus&&!layerFocus.staticOnly&&items.includes(layerFocus)){
   const node={event:layerFocus,items,routeFile:selectionPath}
   if(!tracking&&pinned?.event)pinned={...pinned,...node}
   explainStep(node)
 }else if(tracking||panel.hidden)explainStep(tracking?null:pinned)
 renderHistory()
 levels.querySelectorAll('button').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===level)))
 const count=all.filter(n=>n.kind==='agent').length
 levels.querySelector('span').textContent=count?count+' nguồn · '+all[0].subtitle:'Chờ dữ liệu'
 if(all[0]?.event?.runtime)q('.status').textContent=all[0].event.agent+' · '+items.length+' lời gọi · '+new Set(items.map(e=>e.file)).size+' tệp'
 else if(!count){
   if(businessStep||shownFlow||archived?.review)paintHeading()
   else q('.status').textContent='Chưa ghi nhận hoạt động AI trong dự án này.'
 }
}
function followTrace(force=false){
 const candidates=all.filter(n=>n.kind==='step'||n.kind==='test')
 const target=candidates.find(n=>n.event===layerFocus)||candidates.filter(n=>n.active).sort((a,b)=>Date.parse(b.stamp)-Date.parse(a.stamp))[0]||
   candidates.find(n=>n.event===all[0].items[0])||all.find(n=>n.active&&n.kind==='agent')
 if(!target)return
 if(!force&&focusKey===target.id&&target.x*z+x>=0&&target.y*z+y>=0&&(target.x+(target.width||216))*z+x<=f.clientWidth&&(target.y+64)*z+y<=f.clientHeight)return
 focusKey=target.id
 if(W*z>f.clientWidth||H*z>f.clientHeight)focusTrace(target)

}
function changeLevel(i){
 anchoredTrace(i,focusKey)
}
levels.querySelectorAll('button').forEach((b,i)=>b.onclick=()=>{suspend();changeLevel(i)})
function anchoredTrace(next,preferred){
 const agents=all.filter(n=>n.kind==='agent')
 const distance=n=>Math.hypot(x+(n.x+108)*z-f.clientWidth/2,y+(n.y+32)*z-f.clientHeight/2)
 const before=agents.find(n=>n.id===preferred)||agents.sort((a,b)=>distance(a)-distance(b))[0]||all[0]
 const wasSequence=all[0]?.sequence
 level=next
 layout()
 if(wasSequence||all[0]?.sequence)return fit()
 const after=all.find(n=>n.id===before?.id)
 if(after&&!canvas.position(after.id)){
   x+=(before.x-after.x)*z
   y+=(before.y-after.y)*z
 }
 render()
}
function semanticZoom(old,next){
 if(mode!=='stream'||next===old||all[0]?.sequence)return
 const value=next>old?level+(next>=1.2&&level===1||next>=.85&&level===0?1:0):
   level-(next<.66&&level===1||next<.85&&level===2?1:0)
 if(value!==level)anchoredTrace(value,focusKey)
}
window.explainLog=event=>{
 if(mode!=='stream')switchTo('stream')
 traceDetail({event})
}
window.replayRun=id=>openRun(id,q('[data-nav=stream]'),null,1,true)
window.runSnapshot=()=>archived||(frozen?stream:null)
window.refreshRuntime=async()=>{
 if(!archived?.events[0]?.runtime||archived.events.some(e=>e.finished))return
 const id=selectedRun
 const data=await get('/api/history/'+project.key+'/'+id)
 if(id!==selectedRun||!archived||JSON.stringify(data.events)===JSON.stringify(archived.events))return
 archived=data
 drawTrace()
}
window.syncTrace=state=>{
 held=state
 if(archived){
   stream.runs=state.runs
   if(mode==='stream'){updateContext(all[0]?.items||[]);if(!q('#history-list').matches(':hover'))renderHistory()}
   return
 }
 if(frozen)return
 if(stream.session!==state.session&&tracking){folds.clear();focusKey='';layerFocus=null}
 stream=window.liveActivity(state)

 const key=JSON.stringify([stream.runs?.[0],stream.runs?.filter(r=>r.event.aiRun===layerFocus?.run&&r.event.aiRun),stream.session,stream.agents,stream.events,stream.changes,Math.floor(Date.now()/10000)])
 if(key===signature)return
 const initial=!signature
 const previousHeight=H
 const wasSequence=all[0]?.sequence
 signature=key
 if(mode!=='stream')return
 drawTrace()
 if(initial||!!wasSequence!==!!all[0]?.sequence)fit()
 else if(tracking&&all[0]?.sequence&&previousHeight!==H){
   if(W*z<=f.clientWidth)x=(f.clientWidth-W*z)/2
   y=22+Math.max(0,(f.clientHeight-90-H*z)/2)
   render()
 }
 if(tracking&&!window.initialRun)followTrace()
}
function graph(){
 if(mode==='callgraph'){
   const focus=leaves.find(n=>n.path===flowPath)
   if(!focus)return overview
   const id=rows.indexOf(focus.row)
   const center={...focus,parent:null,open:true,children:[]}
   const neighbors=new Map()
   for(const [source,target,line] of index.calls||[]){
     if(source!==id&&target!==id)continue
     const incoming=target===id
     const key=(incoming?'in:':'out:')+(incoming?source:target)
     const related=leaves[incoming?source:target]
     if(!related)continue
     if(!neighbors.has(key))neighbors.set(key,{...related,graphKey:key,parent:center,incoming,lines:[]})
     neighbors.get(key).lines.push(line)
   }
   center.children=[...neighbors.values()]
   return center
 }
 if(mode==='home')return overview


}
const canvas=window.createBranchFlow(world,view=>{
 const old=z
 x=view.x;y=view.y;z=view.zoom
 semanticZoom(old,z)
 q('#fit').textContent=Math.round(z*100)+'%'
})
function activate(n){
 if(n.file){
   if(!n.children){fileDetail(n);return}
   if(n.open)panel.hidden=true;else fileDetail(n)
 }
 if(n.row){
   selected=n.id;detail(n,true)
   return
 }
 const oldX=n.x,oldY=n.y
 n.open=!n.open
 if(mode==='home'){
   if(n.open)openedFolders.add(n.path);else openedFolders.delete(n.path)
 }
 layout()
 if(!canvas.position(mode+':'+n.path)){
   x+=(oldX-n.x)*z
   y+=(oldY-n.y)*z
 }
 render()
}
function layout(){
 if(mode==='stream')return drawTrace()
 all=[]
 const source=graph()
 const balanced=mode==='callgraph'||(mode==='home'&&source.open&&source.children.length>=2)
 function visit(n,d,c,side,track){
   n.x=d*side*306;n.c=c;n.left=side<0;all.push(n)
   if(n.open&&n.children?.length){
     n.children.forEach((child,i)=>visit(child,d+1,d===0||n.id===1?colors[i%5]:c,side,track))
     n.y=(n.children[0].y+n.children.at(-1).y)/2
   }else{n.y=track.y;track.y+=102}
 }
 if(balanced){
   source.x=0;source.y=0;source.c=colors[0];source.left=false;all.push(source)
   for(const side of [-1,1]){
     const track={y:0},start=all.length
     source.children.forEach((child,i)=>{
       if((mode==='callgraph'?(child.incoming?-1:1):(i%2?1:-1))===side)visit(child,1,colors[i%colors.length],side,track)
     })
     for(const node of all.slice(start))node.y-=(track.y-102)/2
   }
 }else visit(source,0,colors[0],1,{y:0})
 const minX=Math.min(...all.map(n=>n.x)),minY=Math.min(...all.map(n=>n.y))
 for(const n of all){n.x-=minX;n.y-=minY}
 W=Math.max(...all.map(n=>n.x+(n.event?.runtime?314:216)))
 H=Math.max(...all.map(n=>n.y))+64
 const key=n=>mode+':'+(n.graphKey??n.path??n.id??'root')
 canvas.draw(all.map(n=>{
   const folder=n.children&&mode==='home'
   const home=mode==='home'
   const growing=(home||mode==='callgraph')&&branch.some(c=>match(n,c))

   let subtitle
   if(mode==='callgraph')subtitle=n.parent?(n.incoming?'Gọi tới hàm giữa':'Được hàm giữa gọi')+' · dòng '+[...new Set(n.lines)].join(', '):n.row[0].split('/').at(-1)+' · dòng '+n.row[2]
   else if(n.row)subtitle=(match(n,shown)?shown.action+' · ':'')+'Dòng '+n.row[2]
   else if(n.file){
     const git=project.changed===null?'':n.code==='??'?'Chưa theo dõi':n.code?'Thay đổi · '+n.code:'Đã commit'
     subtitle=[n.children?.length?n.children.length+' hàm':'',git].filter(Boolean).join(' · ')||'Tệp dự án'
   }else subtitle=n.count+' tệp'+(n.dirty?' · '+n.dirty+' thay đổi':'')
   return {id:key(n),parent:n.parent?key(n.parent):null,x:n.x,y:n.y,color:n.c,
     title:n.file||n.name,label:n.name,subtitle,folder:!!folder,open:n.open,left:n.left,file:!!n.file,
     classes:!n.parent?(growing?'top growing':'top'):growing?'growing':home&&n.dirty?'dirty':'',
     active:growing||(mode==='callgraph'&&!!shown&&n.parent&&match(n.parent,shown)),stamp:shown?.time,click:()=>activate(n)}
 }))
}
function render(){
 canvas.move(x,y,z)
 q('#fit').textContent=Math.round(z*100)+'%'
}
function fit(){
 if(mode==='stream'&&all[0]?.sequence){
   if(all[0].event?.runtime){
     z=Math.max(.75,Math.min(1,(f.clientWidth-32)/W))
     x=Math.max(16,(f.clientWidth-W*z)/2)
     y=22
     return render()
   }
   const height=f.clientHeight-90
   z=Math.min(1.05,Math.max(.79,(f.clientWidth-32)/W),Math.max(.91,height/H))
   x=(f.clientWidth-W*z)/2
   y=22+Math.max(0,(height-H*z)/2)
   return render()
 }
 z=mode==='stream'?Math.max(.72,Math.min(1.04,(f.clientWidth-36)/W,(f.clientHeight-24)/H)):Math.max(.08,Math.min(1.05,(f.clientWidth-58)/W,(f.clientHeight-90)/H));x=(f.clientWidth-W*z)/2;y=(f.clientHeight-(mode==='stream'?0:20)-H*z)/2;render()}
function center(n){n=canvas.position(mode+':'+(n.path??n.id??'root'))||n;x=f.clientWidth/2-(n.x+108)*z;y=f.clientHeight/2-(n.y+32)*z;render()}
function zoom(r,a=f.clientWidth/2,b=f.clientHeight/2){const t=Math.max(.08,Math.min(2,z*r));const old=z;x=a-(a-x)*t/z;y=b-(b-y)*t/z;z=t;semanticZoom(old,t);render()}
q('.zoom button').onclick=()=>zoom(.8);q('.zoom button:nth-child(3)').onclick=()=>zoom(1.25);q('#fit').onclick=()=>{
 if(mode==='stream'&&all[0]?.event?.runtime){
   z=1
   const selected=all.find(n=>n.event===layerFocus)
   if(selected)focusTrace(selected)
   else fit()
   return
 }
 canvas.reset();layout();fit()
}
async function explainFunction(node,compact){
 const position=rows.indexOf(node.row)
 if(position<0)return
 const box=document.createElement(compact?'details':'section')
 box.className='explanation'
 const add=(parent,tag,text,cls='')=>{
   const child=document.createElement(tag)
   child.className=cls;child.textContent=text;parent.append(child);return child
 }
 if(compact)add(box,'summary','Xem phân tích tự động theo dòng')
 const content=add(box,'section','Đang đọc các bước xử lý…')
 panel.append(box)
 try{
   const result=await get('/api/explain/'+index.version+'/'+position)
   if(!box.isConnected)return
   content.replaceChildren()
   add(content,'strong',result.summary,'purpose')
   add(content,'small','Phân tích mã '+(result.language||'Python')+' · Có thể có nhánh không chạy')
   add(content,'h4','Tham số')
   if(!result.params.length)add(content,'p','Không có tham số ngoài đối tượng hiện tại.')
   for(const [name,type,meaning,extra] of result.params){
     const p=add(content,'p','')
     add(p,'code',name)
     p.append(' '+meaning)
     if(type||extra)add(p,'small',[type,extra].filter(Boolean).join(' · '))
   }
   const entry=(parent,line,text,ref,cls)=>{
     const p=add(parent,'p','',cls)
     add(p,'span','Dòng '+line)
     p.append(' '+text)
     if(ref)add(p,'small',ref)
   }
   if(result.steps.length){
     add(content,'h4','Các bước trong mã')
     let more
     result.steps.forEach(([line,text,ref,cls],i)=>{
       if(i===6){more=add(content,'details','');add(more,'summary','Xem thêm '+(result.steps.length-i)+' bước')}
       entry(more||content,line,text,ref,cls)
     })
   }
   add(content,'h4','Kết quả'+(result.returns?' · '+result.returns:''))
   for(const [line,text] of result.outputs)entry(content,line,text,'','outcome')
   if(result.calls.length){
     const group=add(content,'details','')
     add(group,'summary','Hàm được gọi · '+result.calls.length)
     for(const [line,ref] of result.calls)entry(group,line,ref+'()','','call')
   }
 }catch{
   content.textContent='Chưa đọc được phiên bản này. Chọn lại hàm sau khi sơ đồ cập nhật.'
 }
}
let explanationOpen=false
function detail(n,openExplanation=false){
 n=leaves.find(item=>item.row===n?.row)||n||leaves.find(item=>item.id===selected)
 if(!n)return
 inspected=n?.path
 explanationOpen=openExplanation
 panel.hidden=false
 panel.innerHTML='<button>Đóng</button><b></b><div class="path"></div><button class="ask">Giải thích</button>'
 panel.querySelector('b').textContent=n.name
 panel.querySelector('.path').textContent=project.prefix+n.row[0]+':'+n.row[2]
 panel.querySelector('button').onclick=()=>panel.hidden=true
 const flowButton=document.createElement('button')
 flowButton.textContent='Xem luồng của hàm'
 flowButton.onclick=()=>openCallGraph(n)
 panel.querySelector('.ask').after(flowButton)
 showEdit(n)
 panel.scrollTop=0
 const ask=panel.querySelector('.ask')
 const explainSelected=()=>{
   explanationOpen=true
   ask.remove()
   selected=n.id
   explainFunction(n,false)

 }
 ask.onclick=()=>{suspend();explainSelected()}
 if(openExplanation)explainSelected()
}
function diffSummary(host,edit){
 const rows=window.parseDiff(edit.diff)
 const summary=document.createElement('button')
 summary.className='diff-summary'
 const label=document.createElement('b')
 label.textContent='Xem thay đổi'
 summary.append(label)
 for(const [kind,sign] of [['add','+'],['remove','−']]){
   const count=document.createElement('span')
   count.className='diff-'+kind
   count.textContent=sign+rows.filter(r=>r.kind===kind).length
   summary.append(count)
 }
 summary.onclick=()=>{
   const dialog=q('#comparison'),body=dialog.querySelector('.diff-body')
   dialog.querySelector('h2').textContent=edit.name+'()'
   dialog.querySelector('p').textContent=edit.file+(edit.truncated?' · Chỉ hiển thị phần đầu':'')
   const toggle=dialog.querySelector('.diff-toolbar button')
   toggle.setAttribute('aria-pressed','false')
   body.classList.remove('only')
   toggle.onclick=()=>toggle.setAttribute('aria-pressed',String(body.classList.toggle('only')))
   body.replaceChildren()
   for(const row of rows){
     const line=document.createElement('div')
     line.className='code-row diff-'+row.kind
     for(const part of [row.before,row.after,row.sign,row.code]){
       const cell=document.createElement('span')
       cell.textContent=part??''
       line.append(cell)
     }
     body.append(line)
   }
   dialog.showModal()
   body.scrollTop=body.scrollLeft=0
 }
 host.append(summary)
}
function showEdit(n){
 const edit=historyEdit&&(!n||match(n,historyEdit))?historyEdit:recentChanges.find(change=>match(n,change))
 if(!edit?.diff)return
 const block=document.createElement('section')
 block.className='function-edit'
 const heading=document.createElement('h4')
 heading.textContent='Trước và sau'
 const source=document.createElement('small')
 source.textContent=edit.ambiguous?'Nhiều nguồn cùng khớp':edit.agent||edit.codex?('Khớp '+(edit.agent||'Codex')+' · Mục đích suy từ diff'):'Thay đổi trên đĩa · Mục đích suy từ diff'
 block.append(heading,source)
 for(const reason of edit.reasons){
   const p=document.createElement('p')
   p.textContent=reason
   block.append(p)
 }
 diffSummary(block,edit)
 const tests=document.createElement('section')
 tests.className='edit-tests'
 block.append(tests)
 showTests(tests,edit)
 if(edit.truncated){
   const note=document.createElement('small')
   note.textContent='Diff dài. Chỉ hiển thị phần đầu.'
   block.append(note)
 }
 panel.append(block)
}
function showTests(box,edit){

 const heading=document.createElement('h4')
 heading.textContent='Kiểm thử ghi nhận sau mốc này'
 box.replaceChildren(heading)
 const tests=testsAfter(edit,recentChanges,recentEvents)
 if(!tests.length)box.append('Chưa thấy lệnh kiểm thử trong nhật ký Codex ở khoảng này.')
 for(const event of tests){
   const row=document.createElement('p')
   const status=event.exit===0?'Thoát với mã 0':Number.isInteger(event.exit)?'Thoát với mã '+event.exit:event.state+' · chưa có mã thoát'
   row.textContent=event.test+' · '+status
   box.append(row)
 }
}
window.openTimelineEdit=edit=>{
 suspend()
 if(edit.review){chooseLayer(3,edit);return}
 historyEdit=edit
 const node=edit.action==='Xóa'?null:leaves.find(n=>match(n,edit))
 if(node){openCallGraph(node);q('.status').append(' · Sơ đồ theo mã hiện tại');return}
 panel.hidden=false
 panel.innerHTML='<button>Đóng</button><b></b><p>Hàm không còn trong sơ đồ hiện tại.</p>'
 panel.querySelector('b').textContent=edit.name+'()'
 panel.querySelector('button').onclick=()=>panel.hidden=true
 showEdit(null)
}

function openCallGraph(n){

 if(mode!=='callgraph')viewports.set(mode,{x,y,z})
 mode='callgraph';flowPath=n.path;selected=n.id
 q('.drawer').hidden=true
 detail(n);status();layout();center(all[0])
}
function status(){
 root.classList.toggle('studio',mode==='stream')
 viewTab('graph')
 root.querySelectorAll('.primary button').forEach(b=>b.classList.toggle('on',b.dataset.nav===(mode==='stream'?'stream':'home')))
 levels.hidden=mode!=='stream'
 q('#expand').title=mode==='stream'?'Căn toàn bộ luồng':'Thu gọn các nhánh'
 q('#expand').setAttribute('aria-label',q('#expand').title)
 if(mode==='stream'){
   if(runHeading)paintHeading()
   else q('#view-title').textContent='Luồng hoạt động AI'
   return
 }
 if(mode==='callgraph'){
   q('#view-title').textContent='Luồng gọi hàm'

   const rootNode=graph()
   q('.status').textContent=rootNode.children?.length?'Bên trái gọi vào hàm giữa · Bên phải được hàm giữa gọi':'Chưa xác định được lời gọi trực tiếp trong phạm vi mã đã quét.'
   return
 }
 q('#view-title').textContent='Bản đồ dự án'

 if(mode==='home'){
   q('.status').textContent=changedOnly?'Các nhánh có thay đổi chưa commit':'Mở thư mục → tệp → hàm. Chọn hàm để xem cách xử lý.'
   if(project.changed||changedOnly){
     const b=document.createElement('button');b.textContent=changedOnly?'Xem tất cả':'Chỉ xem thay đổi'
     b.onclick=()=>{changedOnly=!changedOnly;openedFolders.add('');buildOverview();switchTo('home')}
     q('.status').append(b)
   }
   return
 }

}
function switchTo(m){
 q('#history-context').hidden=m!=='stream'||!q('#run-search').value.trim()
 if(mode!==m)setInspector(false)
 if(mode!==m&&all.length)viewports.set(mode,{x,y,z})
 const saved=m===mode?{x,y,z}:viewports.get(m)
 mode=m;trackingUI();q('.drawer').hidden=true
 displayLayer()
 panel.hidden=true;status();layout()
 if(saved){x=saved.x;y=saved.y;z=saved.z;render()}
 else fit()
}

let resizeFrame
window.addEventListener('resize',()=>{
 cancelAnimationFrame(resizeFrame)
 resizeFrame=requestAnimationFrame(()=>{
   if(mode!=='stream'||layer!==1||!all[0]?.sequence)return
   drawTrace()
   x=(f.clientWidth-W*z)/2
   render()
 })
})
function preserveGraphCenter(update){
 const width=f.clientWidth,height=f.clientHeight
 update()
 if(!width||!height||!f.clientWidth||!f.clientHeight||!all.length)return
 x+=(f.clientWidth-width)/2
 y+=(f.clientHeight-height)/2
 if(mode==='stream'&&all[0]?.sequence&&W*z<=f.clientWidth)x=(f.clientWidth-W*z)/2
 canvas.move(x,y,z)
}
function setSidebar(open){
 preserveGraphCenter(()=>root.classList.toggle('compact',!open))
 const button=q('#collapse')
 button.title=open?'Thu gọn thanh bên':'Mở thanh bên'
 button.setAttribute('aria-label',button.title)
 button.setAttribute('aria-expanded',String(open))
}
function setInspector(open){
 preserveGraphCenter(()=>root.classList.toggle('inspector-open',open))
 if(mode==='stream'&&all[0]?.event?.runtime)displayLayer()

}
function setJournal(open){
 if(open&&activeView!=='graph')viewTab('graph')
 preserveGraphCenter(()=>{
   q('#journal').hidden=!open
   if(!open)root.classList.remove('large-log')
 })
 q('#return').setAttribute('aria-expanded',String(open))
}
q('#return').onclick=()=>setJournal(q('#journal').hidden)
q('#close-journal').onclick=()=>{setJournal(false);if(q('#return').offsetParent)q('#return').focus()}

if(window.codeBranchDesktop){
 const toggle=q('#chat-toggle'),chat=q('#codex-chat'),messages=q('#chat-messages')
 const composer=q('#chat-composer'),input=q('#chat-text'),send=q('#chat-send'),feedback=q('#chat-status'),external=q('#chat-open-app')
 const effort=q('#chat-effort')
 let modelOptions={},chosenModel='',chosenEffort=''
 let thread=null,revision=0,timer,rendered=[],history=[],blocked=true
 const savedChat=window.restoredChatState||{}
 window.restoredChatState=null
 const savedWorkspaces=savedChat.workspaces||{}
 const savedProject=savedWorkspaces[project.key]||{}
 const outgoing=new Map(),recovery=new Map(savedProject.recovery||[]),sendErrors=new Map()
 let activeCodexThread=null
 let pinnedThread=savedProject.thread||null,nextSessionRefresh=0,sessionsLoading=false
 const newChat='draft:codex'
 const provider=q('#chat-provider'),sessions=q('#chat-session'),model=q('#chat-model'),attach=q('#chat-attach'),chips=q('#chat-files')
 const changesPanel=q('#prompt-changes'),changesContent=q('#prompt-changes-content')
 const changesBack=q('#prompt-changes-back')
 const reviewGrip=q('#review-grip'),reviewSwitch=q('#review-switch'),reviewMap=q('#review-map')
 const reviewCanvas=changesPanel.closest('.canvas'),requestText=q('#review-request')
 let reviewHeight=0,dragReview=null
 function reviewLayout(){
   const narrow=reviewCanvas.clientWidth<690||reviewCanvas.clientHeight<515
   const max=Math.max(140,reviewCanvas.clientHeight-310)
   const size=Math.min(max,Math.max(140,reviewHeight||Math.round(reviewCanvas.clientHeight*.35)))
   reviewCanvas.style.setProperty('--review-height',size+'px')
   reviewGrip.setAttribute('aria-valuemin','140')
   reviewGrip.setAttribute('aria-valuemax',max)
   reviewGrip.setAttribute('aria-valuenow',size)
   reviewGrip.hidden=narrow
   reviewSwitch.hidden=!narrow
   reviewCanvas.classList.toggle('review-small',narrow&&!changesPanel.hidden)
   if(!narrow||changesPanel.hidden)reviewCanvas.classList.remove('review-show-map')
   reviewSwitch.textContent=reviewCanvas.classList.contains('review-show-map')?'Đối chiếu':'Sơ đồ'
 }
 observeLayout(reviewCanvas,reviewLayout)
 reviewSwitch.onclick=()=>{reviewCanvas.classList.toggle('review-show-map');reviewLayout()}
 reviewGrip.onpointerdown=e=>{
   if(e.button!==0)return
   dragReview={y:e.clientY,size:changesPanel.offsetHeight}
   reviewGrip.setPointerCapture(e.pointerId)
 }
 function resizeReview(size){
   reviewHeight=Math.min(+reviewGrip.getAttribute('aria-valuemax'),Math.max(140,size))
   reviewLayout()
 }
 reviewGrip.onpointermove=e=>{if(dragReview)resizeReview(dragReview.size+dragReview.y-e.clientY)}
 reviewGrip.onlostpointercapture=()=>{dragReview=null}
 reviewGrip.ondblclick=()=>{reviewHeight=0;reviewLayout()}
 reviewGrip.onkeydown=e=>{
   if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return
   e.preventDefault()
   resizeReview(e.key==='Home'?140:e.key==='End'?Infinity:changesPanel.offsetHeight+(e.key==='ArrowUp'?24:-24))
 }
 q('#prompt-changes-request').onclick=()=>{
   requestText.hidden=!requestText.hidden
   q('#prompt-changes-request').setAttribute('aria-expanded',String(!requestText.hidden))
 }
 let selectedPrompt=null
 window.draftFlowQuestion=(scope,text)=>{
   const s=selectedPrompt
   if(!s?.result||selecting||reloading||s.pending||s.project!==project.key||s.provider!==provider.value||
     JSON.stringify(scope)!==JSON.stringify([s.project,s.thread,s.turn,s.provider,JSON.parse(s.result).revision]))
     return 'Đã đổi lượt hoặc dự án. Mở lại sơ đồ.'
   const [session,box,busy]=s.provider==='claude'?[claudeThread,claudeText,claudePending]:
     s.provider==='antigravity'?[agyThread,agyText,agyPending]:[draftThread,input,thread!==draftThread||files.length||pasting]
   if(!session||session!==s.thread||box.disabled||busy||chat.hidden||s.thread.startsWith('ide:'))
     return 'Mở đúng phiên Chat và đợi phiên sẵn sàng.'
   if(box.value)return 'Chat đang có nháp. Đã giữ nguyên nội dung.'
   if(text.length>box.maxLength)return 'Luồng quá dài để đưa vào Chat.'
   box.value=text
   box.dispatchEvent(new Event('input',{bubbles:true}))
   return 'Đã tạo nháp trong Chat. Chưa gửi.'
 }
 const reviewKey=({project,provider,thread,turn})=>JSON.stringify([project,provider,thread,turn])
 function setReviewLink(row,current){
   row.toggleAttribute('data-current',current)
   const button=row.querySelector('.prompt-changes-link')
   button.setAttribute('aria-pressed',String(current))
   button.textContent='Kết quả'
 }
 function markPrompt(selection){
   const key=selection&&reviewKey(selection)
   for(const link of root.querySelectorAll('.review-links'))
     if(link.hasAttribute('data-current')||link.dataset.key===key)setReviewLink(link,link.dataset.key===key)
 }
 const baseline=document.createElement('button')
 baseline.type='button'
 baseline.id='audit-baseline'
 baseline.textContent='Ảnh mốc'
 baseline.title='Chụp giao diện trước khi giao việc'
 q('#chat-title').after(baseline)
 baseline.onclick=()=>{
   const source=provider.value
   window.openAudit({tab:1,selection:{project:project.key,provider:source,thread:source==='codex'&&thread!==newChat?thread:null},
     valid:()=>!selecting&&!reloading&&project.key===projectKey&&source===provider.value})
 }
 window.showPromptResults=page=>{
   if(!selectedPrompt||changesPanel.hidden&&!selectedPrompt.mapOnly)return false
   const control=changesContent.querySelector(page==='compare'?'[data-compare]':page==='summary'?'[data-summary]':'[data-code]')
   if(!control)return true
   control.click()
   return true
 }
 window.closePromptReview=()=>closePromptChanges()
 window.dismissPromptPreview=()=>{
   const previous=selectedPrompt?.previousMap
   closePromptChanges()
   if(previous&&previous.snapshot?.review.key===archived?.review?.key&&previous.project===project.key&&previous.provider===provider.value){
     selectedPrompt=previous
     markPrompt(previous)
     previous.restoring=true
     try{describePromptChanges(JSON.parse(previous.result),previous)}
     finally{delete previous.restoring}
   }
 }
 function closePromptChanges(restoreFocus=false){
   if(selectedPrompt)window.closeAudit()
   const preview=selectedPrompt?.floating
   const opener=selectedPrompt?.opener
   selectedPrompt=null
   markPrompt(null)
   changesPanel.hidden=true
   reviewLayout()
   if(archived?.review&&tracking&&mode==='stream'&&!preview)goLive()
   if(restoreFocus)(opener?.isConnected?opener:messages).focus()
 }
 changesBack.onclick=()=>closePromptChanges(true)
 changesPanel.onkeydown=event=>{
   if(event.key==='Escape'){event.stopPropagation();closePromptChanges(true)}
 }
 function showPromptMap(selection,force=false){
   const snapshot=selection.snapshot
   if(!snapshot||selection!==selectedPrompt||selection.project!==project.key||selecting||reloading)return
   const same=archived?.review?.key===snapshot.review.key
   if(!force&&(!tracking||frozen||mode!=='stream'||archived&&!archived.review))return
   if(!same||force){
     ++requestNumber
     pinned=selectedRun=businessStep=selectionPath=originEvent=runtimeFlow=shownFlow=null
     layer=0;level=1;frozen=false
     folds.clear();canvas.reset()
     setInspector(false);setJournal(false)
     layerFocus=snapshot.changes[0]||snapshot.events[0]
   }else layerFocus=syncObservation([...snapshot.changes,...snapshot.events],layerFocus,false)
   archived=snapshot
   if(mode!=='stream')switchTo('stream')
   if(activeView!=='graph'&&(!same||force))viewTab('graph')
   drawTrace()
   journalState=snapshot;renderJournal();renderRuns()
   reviewMap.hidden=true
   if(force){
     const scope=changesContent.querySelector('.prompt-results p')
     scope.textContent='Cùng lượt trên sơ đồ · Phiên '+selection.thread.slice(-8)
     scope.classList.remove('scope-warning')
   }
   if(force&&!reviewSwitch.hidden){reviewCanvas.classList.add('review-show-map');reviewLayout()}
 }
 reviewMap.onclick=()=>showPromptMap(selectedPrompt,true)
 function describePromptChanges(data,selection){
   if(selection.result){
     const current=document.querySelector('.cb-audit[open][data-review-tab]')
     if(current){selection.report=current.dataset.reviewTab;window.closeAudit()}
   }
   const fragment=document.createDocumentFragment()
   const files=data.files||[]
   const attempts=data.attempts||[]
   const runs=data.runs||[],tests=runs.filter(run=>run.test)
   const scope=document.createElement('p')
   selection.snapshot=window.observations.promptSnapshot(selection,data)
   reviewMap.hidden=!selection.snapshot
   if(selection.mapOnly&&!selection.restoring)showPromptMap(selection)
   const sameMap=selection.snapshot&&archived?.review?.key===selection.snapshot.review.key
   scope.classList.toggle('scope-warning',!sameMap)
   scope.textContent=!selection.snapshot?'Chưa có sơ đồ cho lượt này. Sơ đồ đang mở thuộc lựa chọn trước.':
     sameMap?'Cùng lượt trên sơ đồ · Phiên '+selection.thread.slice(-8):'Sơ đồ đang hiển thị lựa chọn khác. Bấm “Xem lượt này trên sơ đồ” để chuyển.'
   const results=document.createElement('section')
   results.append(scope)
   if(data.linked&&!data.legacy){
     const heading=document.createElement('h3')
     const outcome=window.reviewOutcome(data)
     heading.textContent=outcome.text
     heading.dataset.tone=outcome.tone
     results.append(heading)
     if(tests.length){
       const list=renderRunResults(tests,selection.provider==='codex'?selection:null,selection.turn)
       list.open=changesContent.querySelector('.prompt-results .chat-runs:not(.other-runs)')?.open??true
       results.append(list)
     }
     const other=runs.filter(run=>!run.test)
     if(other.length){
       const list=renderRunResults(other,selection.provider==='codex'?selection:null,selection.turn,'Lệnh khác')
       list.classList.add('other-runs')
       list.open=Boolean(changesContent.querySelector('.other-runs')?.open)
       results.append(list)
     }
     const warning=document.createElement('p')
     warning.textContent=[data.continuation?'Tin xen giữa lượt. Chỉ hiện các thao tác nối tiếp trong nhật ký.':'',
       data.editedAfterTest?'Kết quả bên trên thuộc lần chạy trước khi lưu mã mới nhất.':
       outcome.tone==='good'?'Mở “Từng yêu cầu” để kiểm tra phần nào đã làm đúng.':
       outcome.tone==='bad'?'Kiểm tra lệnh báo lỗi và phạm vi đã chạy.':
       !tests.length&&files.length?'Hãy yêu cầu AI kiểm thử phần vừa sửa.':''].filter(Boolean).join(' ')
     if(warning.textContent)results.append(warning)
   }
   const note=document.createElement('p')
   note.textContent=data.error||(data.legacy?'Phiên agy cũ chỉ lưu hỏi đáp, thiếu nhật ký sửa tệp và chạy lệnh.':
     files.length?files.length+' tệp đã thay đổi':
     !data.linked?'Chưa liên kết được thay đổi với lượt này.':
     data.status==='inProgress'?'AI đang xử lý. Chưa ghi nhận tệp đã sửa.':'Chưa ghi nhận tệp đã lưu. Lệnh shell có thể sửa tệp mà không lưu diff.')
   if(data.linked&&!data.legacy){
     const controls=document.createElement('div')
     controls.className='audit-launch'
     const valid=()=>selectedPrompt===selection&&!selecting&&!reloading&&project.key===projectKey&&selection.provider===provider.value
     for(const [tab,title] of [[7,'Trước / Sau'],[4,'Kết quả'],[6,'Mã và lệnh']]){
       const b=document.createElement('button')
       b.type='button';b.textContent=title
       if(tab===7)b.dataset.compare='true'
       if(tab===4)b.dataset.summary='true'
       if(tab===6)b.dataset.code='true'
       b.onclick=()=>window.openAudit({index,prefix:project.prefix,selection,data,tab:selection.nextTab??tab,valid,content:changesContent,showMap:()=>{
         delete selection.previousMap
         selection.floating=false
         selection.mapOnly=true
         changesPanel.hidden=true
         reviewLayout()
         showPromptMap(selection,true)
       },openFile:(path,evidence)=>{
         if(!reviewSwitch.hidden){reviewCanvas.classList.remove('review-show-map');reviewLayout()}
         const file=[...changesContent.querySelectorAll('.prompt-file')].find(f=>f.dataset.path===path)
         if(!file)return
         file.open=true
         changesContent.querySelector('.audit-hit')?.classList.remove('audit-hit')
         const hits=evidence?[...file.querySelectorAll('.diff-add,.diff-remove')].filter(row=>
           (row.children[2].textContent+row.lastElementChild.textContent).slice(0,220)===evidence):[]
         const target=hits.length===1?hits[0]:file.firstElementChild
         if(hits.length===1){
           selection.path=path
           target.classList.add('audit-hit');target.tabIndex=-1
         }
         target.focus({preventScroll:true})
         target.scrollIntoView({block:hits.length===1?'center':'nearest',inline:'nearest'})
       }})
       controls.append(b)
     }
     fragment.append(controls)
   }
   fragment.append(note)
   if(attempts.length){
     const heading=document.createElement('h3')
     heading.textContent='Thao tác sửa chưa hoàn tất'
     const list=document.createElement('ul')
     list.className='prompt-attempts'
     const labels={unknown:'Chưa xác nhận đã lưu',declined:'Yêu cầu sửa bị từ chối',failed:'Thao tác sửa thất bại',inProgress:'Đang thực hiện'}
     for(const {status,path} of attempts){
       const entry=document.createElement('li'),label=document.createElement('strong')
       label.textContent=labels[status]||status
       entry.append(label)
       if(path){const file=document.createElement('code');file.textContent=path;entry.append(file)}
       list.append(entry)
     }
     fragment.append(heading,list)
   }
   const scrollTop=changesContent.scrollTop
   const focusedPath=document.activeElement?.closest('details')?.dataset.path
   for(const {path,edits} of files){
     const file=document.createElement('details'),summary=document.createElement('summary')
     const fileName=document.createElement('span'),counts=document.createElement('small')
     const parsed=edits.map(edit=>({edit,rows:window.parseDiff(edit.diff)}))
     const rows=parsed.flatMap(item=>item.rows)
     const added=rows.filter(row=>row.kind==='add').length
     const removed=rows.filter(row=>row.kind==='remove').length
     file.className='prompt-file'
     file.dataset.path=path
     file.name='prompt-diff'
     file.open=selection.path===path
     fileName.textContent=path
     counts.textContent=rows.length?('+'+added+' −'+removed):'Chưa có diff'
     summary.append(fileName,counts)
     file.append(summary)
     file.addEventListener('toggle',()=>{
       if(selectedPrompt!==selection||!file.isConnected)return
       if(file.open){
         const opened=selection.path!==path
         selection.path=path
         // Reveal the diff inside its own pane. Preserve scroll on refresh or a specific line jump.
         if(opened){
           const pane=changes.scrollHeight>changes.clientHeight?changes:changesContent
           const bounds=pane.getBoundingClientRect(),box=file.getBoundingClientRect()
           if(box.bottom>bounds.bottom||box.top<bounds.top)pane.scrollTop+=box.top-bounds.top
         }
       }
       else if(selection.path===path)selection.path=null
     })
     for(const [index,{edit,rows}] of parsed.entries()){
       if(parsed.length>1||edit.name||edit.truncated){
         const title=document.createElement('p')
         title.textContent=[parsed.length>1?'Lần sửa '+(index+1):'',edit.name,edit.truncated?'Diff đã cắt bớt':''].filter(Boolean).join(' · ')
         file.append(title)
       }
       if(!rows.length){
         const missing=document.createElement('p')
         missing.textContent='Có ghi nhận sửa tệp nhưng chưa có nội dung diff.'
         file.append(missing)
         continue
       }
       const diff=document.createElement('div')
       diff.className='prompt-diff'
       diff.tabIndex=0
       diff.setAttribute('aria-label','Diff '+path)
       for(const row of rows){
         const line=document.createElement('div')
         line.className='code-row diff-'+row.kind
         for(const value of [row.before,row.after,row.sign,row.code]){
           const segment=document.createElement('span')
           segment.textContent=value??''
           line.append(segment)
         }
         diff.append(line)
       }
       file.append(diff)
     }
     fragment.append(file)
   }
   const changes=document.createElement('section')
   changes.className='prompt-files'
   results.className='prompt-results'
   changes.append(fragment)
   const positions=[...changesContent.children].map(el=>el.scrollTop)
   changesContent.replaceChildren(changes,results)
   if(selection.floating&&(!data.linked||data.legacy)){
     window.openAudit({selection,data:{...data,files:[],runs:[]},tab:7,valid:()=>selectedPrompt===selection&&project.key===selection.project&&!selecting&&!reloading})
     return
   }
   if(selection.report){
     const tab=selection.report
     selection.report=false
     if(tab!=='summary'&&tab!=='code')selection.nextTab=Number(tab)
     changes.querySelector(tab==='code'?'[data-code]':'[data-summary]')?.click()
     delete selection.nextTab
   }
   changes.scrollTop=positions[0]||0
   results.scrollTop=positions[1]||0
   changesContent.scrollTop=scrollTop
   if(focusedPath)[...changesContent.querySelectorAll('details')].find(e=>e.dataset.path===focusedPath)?.firstElementChild.focus({preventScroll:true})
 }
 async function refreshPromptChanges(selection){
   if(!selection||!selection.turn||selection.pending)return
   if(selection.loading){selection.refreshAgain=true;return}
   selection.loading=true
   try{
     const data=await window.pywebview.api.chat_prompt_changes(selection.project,selection.thread,selection.turn,selection.provider)
     if(selectedPrompt!==selection||selecting||reloading||selection.provider!==provider.value||project.key!==selection.project)return
     const key=JSON.stringify(data)
     if(key!==selection.result){selection.result=key;describePromptChanges(data,selection)}
   }catch{
     if(selectedPrompt===selection){selection.result=null;describePromptChanges({error:'Chưa đọc được thay đổi của lượt này.'},selection)}
   }finally{
     selection.loading=false
     if(selection.refreshAgain&&selectedPrompt===selection&&!selecting&&!reloading){
       selection.refreshAgain=false
       refreshPromptChanges(selection)
     }
   }
 }
 function openPromptChanges(item,opener,target,path=null,report='summary'){
   window.closeAudit()
   ++requestNumber
   const selection={...target,turn:item.turn,text:item.text,opener,path,report,pending:item.pending||item.local,floating:!!item.turn&&!item.pending&&!item.local}
   if(selection.floating&&selectedPrompt?.mapOnly)selection.previousMap=selectedPrompt
   selectedPrompt=selection
   markPrompt(selection)
   const excerpt=item.text.split('\n').find(line=>line.trim())?.trim()||''
   const promptSummary=q('#prompt-changes-request')
   const source={codex:'Codex',claude:'Claude Code',antigravity:'Antigravity'}[target.provider]
   q('#prompt-changes-title').textContent=source+(item.turn?' · Lượt '+item.turn.slice(-8):'')
   q('#prompt-changes-title').title='Phiên '+(target.thread||'')+' · Lượt '+(item.turn||'')
   promptSummary.textContent=excerpt
   promptSummary.title='Bấm để xem hoặc thu gọn toàn bộ yêu cầu'
   requestText.textContent=item.text
   requestText.hidden=reviewMap.hidden=true
   promptSummary.setAttribute('aria-expanded','false')
   reviewCanvas.classList.remove('review-show-map')
   changesPanel.hidden=selection.floating
   if(!selection.floating)reviewLayout()
   changesContent.scrollTop=0
   changesContent.textContent='Đang đọc thay đổi của lượt…'
   if(!selection.floating)changesBack.focus()
   if(!item.turn||item.pending||item.local){
     changesContent.textContent=item.pending||item.local?'Tin nhắn đang chờ gửi hoặc xử lý. Chưa có thay đổi theo lượt.':'Chưa liên kết được prompt với lượt này.'
     return
   }
   refreshPromptChanges(selection)
 }
 const latestChat=document.createElement('button')
 latestChat.type='button'
 latestChat.textContent='↓ Tin mới nhất'
 latestChat.className='chat-jump'
 latestChat.hidden=true
 composer.before(latestChat)
 const atBottom=()=>messages.scrollHeight-messages.clientHeight-messages.scrollTop<36
 messages.addEventListener('scroll',()=>{latestChat.hidden=atBottom()})
 latestChat.onclick=()=>{messages.scrollTop=messages.scrollHeight;latestChat.hidden=true}
 const drafts=new Map(savedProject.drafts||[])
 const chatProject=q('#chat-project')
 const worktreeLabel=q('#chat-worktree')
 const linkToggle=q('#chat-link-toggle'),linkForm=q('#chat-link-form'),linkInput=q('#chat-link-input'),launchThread=q('#chat-launch-thread')
 const linkStatus=q('#chat-link-status'),linkSubmit=linkForm.querySelector('button[type=submit]')
 let linkedWorkspace=null,launchTarget=null
 function showLinkStatus(message){
   linkStatus.textContent=message
   linkStatus.hidden=!message
 }
 function setLinkForm(open){
   linkForm.hidden=!open
   linkToggle.setAttribute('aria-expanded',String(open))
   if(open)linkInput.focus()
   else showLinkStatus('')
 }
 linkToggle.onclick=()=>setLinkForm(linkForm.hidden)
 async function followThread(target,report=message=>{feedback.textContent=message}){
   if(target.error){report(target.error);return}
   if(target.project===project.key&&!currentPickerProject?.auto){
     pinChatThread(target.thread)
     sessions.onchange()
     setLinkForm(false)
     return
   }
   linkedWorkspace=target
   chatProject.disabled=send.disabled=true
   if(!await selectWorkspace(target.project)){
     linkedWorkspace=null
     chatProject.disabled=false
     send.disabled=blocked||outgoing.has(thread)
     report('Chưa mở được dự án của phiên Codex này.')
   }
 }
 linkInput.onpaste=event=>{
   const reference=event.clipboardData?.getData('text/plain').trim()
   if(!reference)return
   event.preventDefault()
   if(linkSubmit.disabled)return
   linkInput.value=reference
   linkForm.requestSubmit()
 }
 linkForm.onsubmit=async event=>{
   event.preventDefault()
   if(selecting||linkSubmit.disabled)return
   linkSubmit.disabled=true
   linkInput.readOnly=true
   showLinkStatus('Đang tìm dự án và phiên Codex…')
   try{
     const target=await window.pywebview.api.chat_resolve_thread(linkInput.value)
     if(!selecting)await followThread(target,showLinkStatus)
   }catch{showLinkStatus('Không xác định được phiên Codex từ liên kết này.')}
   finally{
     linkSubmit.disabled=false
     linkInput.readOnly=false
   }
 }
 launchThread.onclick=()=>{if(launchTarget&&!selecting)followThread(launchTarget)}
 window.pywebview.api.chat_launch_thread().then(target=>{
   if(!target||target.thread===thread&&target.project===project.key)return
   launchTarget=target
   launchThread.hidden=false
 }).catch(()=>{})

 function syncChatProjects(workspace){
   const summary=q('#chat-target-summary')
   summary.textContent=workspace.worktreeName||workspace.name||workspace.root?.split(/[\\/]/).pop()||'Dự án và phiên'
   summary.title=workspace.root||'Chọn dự án và phiên'
   fillProjectPicker(chatProject,workspace,workspace.key)
   worktreeLabel.hidden=!workspace.worktreeName
   worktreeLabel.textContent=workspace.worktreeName?'Worktree · '+workspace.worktreeName:''
   worktreeLabel.title=workspace.worktreeName?workspace.root:''
 }
 window.syncChatProjects=syncChatProjects
 // A turn still running may never confirm, so its prompt stays recoverable.
 const joinDrafts=(...texts)=>texts.filter(text=>text?.trim()).join('\n\n')
 function unsentDrafts(saved,pending){
   const all=new Map(saved)
   if(pending)all.set(pending.thread,joinDrafts(pending.prompt,all.get(pending.thread)))
   return [...all]
 }
 const growInput=box=>{box.style.height='auto';if(box.scrollHeight)box.style.height=Math.min(box.scrollHeight+2,Math.round(innerHeight*.3))+'px'}
 function setInput(box,text){
   if(box.value!==text)box.value=text
   growInput(box)
 }
 window.captureChatState=()=>{
   if(draftThread)drafts.set(draftThread,{text:input.value,files,model:chosenModel,effort:chosenEffort})
   const pendingRecovery=new Map(recovery)
   for(const [id,pending] of outgoing)if(!pending.seen)pendingRecovery.set(id,pending.draft)
   const workspaces={...savedWorkspaces,[project.key]:{
     provider:provider.value,thread:pinnedThread,drafts:[...drafts],recovery:[...pendingRecovery],
     runSessions:{...runSessions},agy:{thread:agyThread,follow:agyFollow,model:agyModel.value,drafts:unsentDrafts(agyDrafts,agyPending)},
     claude:{thread:claudeThread,follow:claudeFollow,model:claudeModel.value,drafts:unsentDrafts(claudeDrafts,claudePending),files:[...claudeFiles],targetsOpen:targetOpen.claude},
     targetsOpen:targetOpen.other
   }}
   if(linkedWorkspace){
     const {project:key,thread:id}=linkedWorkspace
     workspaces[key]={...workspaces[key],provider:'codex',thread:id}
   }
   return {layout:2,open:!chat.hidden,provider:provider.value,sidebar:!root.classList.contains('compact'),
     simple:root.classList.contains('simple'),toolbar:root.classList.contains('top-tools-open'),workspaces}
 }
 let checkpointTimer
 window.chatCheckpoint=()=>{
   const {workspaces,...display}=window.captureChatState()
   return {project:project.key,version:performance.timeOrigin+performance.now(),
     workspace:{...workspaces[project.key],thread:pinnedThread||thread},display}
 }
 window.saveChatCheckpoint=async()=>{
   clearTimeout(checkpointTimer)
   return window.pywebview.api.save_chat_checkpoint(window.chatCheckpoint())
 }
 function saveChatSoon(){
   clearTimeout(checkpointTimer)
   checkpointTimer=setTimeout(()=>window.saveChatCheckpoint().catch(()=>{}),300)
 }
 chatProject.onchange=async()=>{
   const key=chatProject.value
   if(toggleWorktreePicker(chatProject,project,project.key)||key===project.key)return
   chatProject.value=project.key
   if(key==='@folder'){await chooseProjectFolder(chatProject,project.key);return}
   chatProject.disabled=send.disabled=true
   const wasOpen=targetDetails.open
   targetDetails.open=false
   targetOpen[targetMode]=false
   if(!await selectWorkspace(key)){
     targetDetails.open=wasOpen
     chatProject.value=project.key
     chatProject.disabled=false
     send.disabled=blocked||outgoing.has(thread)
     feedback.textContent='Chưa mở được dự án đã chọn.'
   }
 }
 const recover=document.createElement('button')
 recover.type='button';recover.hidden=true;recover.textContent='Khôi phục tin trước'
 feedback.after(recover)
 recover.onclick=()=>{
   const prior=recovery.get(thread)
   if(!prior)return
   if(input.value||files.length)recovery.set(thread,{text:input.value,files,model:chosenModel,effort:chosenEffort})
   else recovery.delete(thread)
   input.value=prior.text;files=prior.files;restoreModel(prior)
   recover.hidden=!recovery.has(thread);drawFiles();input.focus()
 }
 function showNewChat(){
   clearTimeout(timer)
   revision++
   thread=newChat
   pinChatThread(thread)
   switchDraft(thread)
   history=[];rendered=[];messages.replaceChildren();latestChat.hidden=true
   external.disabled=true
   input.disabled=false
   blocked=false
   const busy=outgoing.has(newChat)
   send.disabled=busy||selecting
   send.title='Gửi để tạo cuộc trò chuyện Codex mới'
   send.setAttribute('aria-label',send.title)
   q('#chat-title').title='Cuộc trò chuyện Codex mới'
   q('#chat-session-id').textContent='Codex · Cuộc trò chuyện mới'
   q('#chat-session-id').removeAttribute('title')
   feedback.textContent=busy?'Đang tạo cuộc trò chuyện…':sendErrors.get(newChat)||'Phiên được tạo khi gửi tin đầu tiên.'
   recover.hidden=!recovery.has(newChat)
   renderChat()
   input.focus()
 }
 q('#chat-new').onclick=()=>{
   if(selecting)return
   closePromptChanges()
   showNewChat()
 }
 function pinChatThread(id){
   if(!id)return
   pinnedThread=id
   if(![...sessions.options].some(option=>option.value===id))sessions.add(new Option(id===newChat?'Cuộc trò chuyện mới':'Codex · '+id.slice(-8),id))
   sessions.value=id
 }
 input.addEventListener('input',()=>{
   if(input.value&&thread===draftThread)pinChatThread(thread)
   if(sendErrors.delete(thread))feedback.textContent=''
   saveChatSoon()
 })
 let files=[],draftThread=null,pasting=0
 window.chatAttachmentsPending=()=>pasting>0
 const imageFile=file=>/\.(?:png|jpe?g|webp)$/i.test(file)
 async function savePastedImage(image,maxBytes){
   if(image.size>maxBytes||!/^image\/(png|jpeg|webp)$/.test(image.type))throw Error()
   const data=await new Promise((resolve,reject)=>{
     const reader=new FileReader()
     reader.onload=()=>resolve(reader.result)
     reader.onerror=reject
     reader.readAsDataURL(image)
   })
   const path=await window.pywebview.api.chat_paste_image(data)
   if(!path)throw Error()
   return path
 }
 function drawFiles(){
   chips.replaceChildren()
   for(const file of files){
     const chip=document.createElement('button')
     chip.type='button';chip.title=file;chip.textContent=file.split(/[\\/]/).pop()+' ×'
     chip.onclick=()=>{files=files.filter(f=>f!==file);drawFiles()}
     chips.append(chip)
   }
   q('#chat-mode').textContent=files.some(imageFile)?'Ảnh sẽ được gửi cùng tin nhắn.':files.length?'Gửi đường dẫn tệp cục bộ.':''
   if(draftThread)saveChatSoon()
 }
 function addDraftFiles(id,paths){
   if(!id||!paths.length)return
   if(id===draftThread){
     files=[...new Set([...files,...paths])]
     drawFiles()
   }else{
     const draft=drafts.get(id)||{text:'',files:[],model:''}
     drafts.set(id,{...draft,files:[...new Set([...draft.files,...paths])]})
     saveChatSoon()
   }
 }
 function restoreModel(draft){
   chosenModel=draft?.model||''
   chosenEffort=draft?.effort||''
   model.value=chosenModel
   const option=modelOptions[chosenModel]
   const levels=option?.efforts||[]
   const label=value=>value==='xhigh'?'Extra High':value[0].toUpperCase()+value.slice(1)
   effort.replaceChildren(new Option(chosenModel?'Mặc định':'Suy luận',''))
   for(const level of levels)effort.add(new Option(label(level),level))
   effort.disabled=!levels.length
   effort.title=!chosenModel?'Chọn model để chỉnh mức suy luận':'Mức suy luận'
   effort.value=chosenEffort
 }
 model.onchange=()=>{restoreModel({model:model.value});drawFiles()}
 effort.onchange=()=>{chosenEffort=effort.value;drawFiles()}
 attach.onclick=async()=>{
   const id=draftThread
   if(id===thread)pinChatThread(id)
   try{
     const paths=await window.pywebview.api.chat_files()
     addDraftFiles(id,paths)
   }catch{feedback.textContent='Không mở được trình chọn tệp.'}
 }
 input.addEventListener('paste',async event=>{
   const clipboard=event.clipboardData
   const listed=[...(clipboard?.files||[])].filter(file=>file.type.startsWith('image/'))
   const images=listed.length?listed:[...(clipboard?.items||[])]
     .filter(item=>item.kind==='file'&&item.type.startsWith('image/')).map(item=>item.getAsFile()).filter(Boolean)
   if(!images.length||!draftThread||draftThread!==thread)return
   event.preventDefault()
   const id=draftThread
   pinChatThread(id)
   pasting++
   try{
     for(const image of images){
       addDraftFiles(id,[await savePastedImage(image,10*1024*1024)])
     }
   }catch{
     if(id===draftThread)feedback.textContent='Không dán được ảnh. Dùng PNG, JPEG hoặc WebP tối đa 10 MB mỗi ảnh.'
   }finally{pasting--}
 })
 const fitDraft=()=>{input.style.height='auto';input.style.height=Math.min(input.scrollHeight+2,Math.round(innerHeight*.2))+'px'}
 input.addEventListener('input',fitDraft)
 input.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();if(!e.repeat)composer.requestSubmit()}}
 function leaveDraft(){
   if(!draftThread)return
   drafts.set(draftThread,{text:input.value,files,model:chosenModel,effort:chosenEffort})
   draftThread=null;input.value='';files=[];drawFiles()
 }
 function switchDraft(id){
   if(id===draftThread)return
   leaveDraft()
   draftThread=id
   const d=drafts.get(id)
   // Text typed while the session was still loading belongs to the session being opened.
   const typed=input.value
   input.value=[d?.text,typed!==d?.text&&typed].filter(Boolean).join('\n');files=[...new Set([...d?.files||[],...files])];restoreModel(d);drawFiles()
 }
 drawFiles()
 window.pywebview.api.chat_models().then(options=>{
   modelOptions=options
   for(const [id,option] of Object.entries(options))model.add(new Option(option.name,id))
   restoreModel({model:chosenModel,effort:chosenEffort})
   if(!Object.keys(options).length)model.options[0].text='Model phiên · chưa tải được danh sách'
 }).catch(()=>{model.options[0].text='Chưa tải được model'})

 sessions.onchange=()=>{
   closePromptChanges()
   clearTimeout(timer)
   history=[];blocked=true;recover.hidden=true
   pinnedThread=sessions.value||null
   // The draft changes owner at once, even if the session then fails to load.
   leaveDraft()
   if(pinnedThread)switchDraft(pinnedThread)
   saveChatSoon()
   if(pinnedThread===newChat){showNewChat();return}
   thread=null
   q('#chat-session-id').textContent=''
   messages.replaceChildren()
   rendered=[]
   send.disabled=true
   external.disabled=true
   feedback.textContent='Đang đọc cuộc trò chuyện…'
   load(++revision)
 }
 toggle.hidden=false
 async function refreshChatSessions(version){
   if(sessionsLoading)return
   sessionsLoading=true
   nextSessionRefresh=Date.now()+4000
   try{
     const options=await window.pywebview.api.chat_options(project.key)
     if(version!==revision)return
     const label=thread&&thread!==newChat?'Tự theo dõi · '+thread.slice(-8):'Tự theo dõi theo dự án'
     const entries=Object.entries(options)
     if(pinnedThread&&pinnedThread!==newChat&&!Object.hasOwn(options,pinnedThread))entries.push([pinnedThread,'Phiên đã ghim'])
     const list=[[label,''],...entries.map(([id,title])=>[title+' · '+id.slice(-8),id])]
     if(pinnedThread===newChat||outgoing.has(newChat)||drafts.get(newChat)?.text||drafts.get(newChat)?.files.length)list.push(['Cuộc trò chuyện mới',newChat])
     const current=[...sessions.options].map(o=>[o.text,o.value])
     if(JSON.stringify(current)!==JSON.stringify(list)){
       sessions.replaceChildren(...list.map(([title,id])=>new Option(title,id)))
     }
     sessions.value=pinnedThread||''
     sessions.disabled=false
   }catch{}finally{sessionsLoading=false}
 }
 function setOpen(open){
   closePromptChanges()
   clearTimeout(timer)
   revision++
   preserveGraphCenter(()=>{
     chat.hidden=!open
     root.classList.toggle('chat-open',open)
   })
   toggle.setAttribute('aria-expanded',String(open))
   if(!dock.hidden)showDockTab(open?1:0)
   if(open){
     history=[];blocked=true;recover.hidden=true
     thread=null;rendered=[];messages.replaceChildren();send.disabled=true;external.disabled=true
     q('#chat-session-id').textContent=''
     feedback.textContent='Đang đọc cuộc trò chuyện…'
     sessions.replaceChildren(new Option('Tự theo dõi theo dự án',''))
     if(pinnedThread)pinChatThread(pinnedThread)
     sessions.disabled=false
     if(provider.value!=='codex')readRuns()
     else{
       if(pinnedThread===newChat)showNewChat()
       else load(revision)
       refreshChatSessions(revision)
       input.focus()
     }
     requestAnimationFrame(fitDraft)
   }else{
     clearTimeout(runTimer)
     ++runRevision
     toggle.focus()
   }
   saveChatSoon()
 }
 const imageDialog=document.createElement('dialog')
 imageDialog.className='chat-image-dialog'
 imageDialog.setAttribute('aria-label','Ảnh đính kèm')
 const closeImage=document.createElement('button'), fullImage=document.createElement('img')
 closeImage.type='button'
 closeImage.textContent='Đóng ảnh'
 closeImage.onclick=()=>imageDialog.close()
 fullImage.alt='Ảnh đính kèm'
 imageDialog.append(closeImage,fullImage)
 imageDialog.onclose=()=>fullImage.removeAttribute('src')
 chat.append(imageDialog)
 const loadImages=new IntersectionObserver(entries=>{
   for(const {target:button,isIntersecting} of entries)if(isIntersecting){
     loadImages.unobserve(button)
     button.loadImage()
   }
 },{root:messages,rootMargin:'100px'})
 function renderChatImages(item,target){
   const container=document.createElement('div')
   container.className='chat-image-list'
   item.images.forEach((key,i)=>{
     const button=document.createElement('button')
     button.type='button'
     button.textContent='Ảnh '+(i+1)
     button.setAttribute('aria-label','Mở ảnh '+(i+1))
     let loading
     button.loadImage=()=>loading??=(async()=>{
       try{
         const image=await window.pywebview.api.chat_message_image(target.project,target.thread,key)
         if(!image)return null
         const thumbnail=document.createElement('img')
         thumbnail.src=image
         thumbnail.alt='Ảnh '+(i+1)
         button.replaceChildren(thumbnail)
         return image
       }catch{return null}
     })()
     button.onclick=async()=>{
       const image=await button.loadImage()
       if(!button.isConnected)return
       if(!image){button.textContent='Không đọc được ảnh '+(i+1);return}
       fullImage.src=image
       if(!imageDialog.open)imageDialog.showModal()
     }
     container.append(button)
     loadImages.observe(button)
   })
   return container
 }
 function renderChatChanges(item,target){
   const section=document.createElement('section'), head=document.createElement('div')
   section.className='chat-change-card'
   head.className='chat-change-head'
   const {files,prompt}=item.changes
   const title=document.createElement('strong')
   title.textContent='Đã sửa '+files.length+' tệp'
   const turn={turn:item.turn,text:prompt}
   const button=(label,path)=>{
     const b=document.createElement('button')
     b.type='button';b.textContent=label
     b.onclick=()=>openPromptChanges(turn,b,target,path,path?'code':label==='Trước / Sau'?'7':'summary')
     return b
   }
   const counts=(added,removed)=>{
     const result=document.createElement('span')
     result.className='chat-change-counts'
     const plus=document.createElement('span'),minus=document.createElement('span')
     plus.textContent='+'+added;minus.textContent='−'+removed
     result.append(plus,minus)
     return result
   }
   head.append(title,counts(files.reduce((n,f)=>n+f.added,0),files.reduce((n,f)=>n+f.removed,0)),button('Trước / Sau'),button('Kết quả'))
   section.append(head)
   const fileRow=({path,added,removed})=>{
     const row=button(path.split('/').at(-1),path)
     row.className='chat-change-row'
     row.title=path
     row.append(counts(added,removed))
     return row
   }
   section.append(...files.slice(0,3).map(fileRow))
   if(files.length>3){
     const more=document.createElement('details'),summary=document.createElement('summary')
     summary.textContent='Xem thêm '+(files.length-3)+' tệp'
     more.append(summary,...files.slice(3).map(fileRow))
     section.append(more)
   }
   return section
 }
 function renderRunResults(runs,target=null,turn=null,prefix=''){
   const list=document.createElement('details'),head=document.createElement('summary')
   list.className='chat-runs'
   const failed=runs.filter(r=>r.state==='failed').length
   const tests=runs.filter(r=>r.test).length
   const unknown=runs.filter(r=>r.state==='unknown').length
   const running=runs.filter(r=>r.state==='running').length
   const recovered=failed&&tests===runs.length&&window.reviewOutcome?.({runs}).tone==='good'
   head.textContent=[prefix,tests===runs.length?tests+' lần kiểm thử':runs.length+(turn&&!prefix?' lệnh trong lượt này':' lệnh'),tests&&tests!==runs.length&&tests+' lệnh kiểm thử',failed&&failed+(recovered?' lần trước báo lỗi':' lỗi'),
     running&&running+' đang chạy',unknown&&unknown+' chưa rõ',runs.every(r=>r.state==='ok')&&'Tất cả mã 0'].filter(Boolean).join(' · ')
   if(failed&&!recovered)head.dataset.state='failed'
   list.append(head)
   const labels={failed:'Báo lỗi',running:'Đang chạy',reported:'Công cụ không báo lỗi',unknown:'Chưa rõ kết quả',ok:'Hoàn tất'}
   runs.forEach((run,index)=>{
     const row=document.createElement('div'),name=document.createElement('code'),state=document.createElement('span')
     name.textContent=(index+1)+'. '+run.label+(run.summary?' · '+run.summary:'')
     state.textContent=run.issue==='runtimeUnavailable'?'Codex chưa khởi tạo được shell':run.code==null?labels[run.state]:'Mã thoát '+run.code
     if(run.test&&run.summary&&run.state==='reported'&&run.code==null){
       const result=window.reviewOutcome({runs:[run]})
       if(result.tone==='bad'){state.textContent='Báo lỗi';state.dataset.state='failed'}
       else state.hidden=true
     }
     state.dataset.state=run.state
     if(!target?.thread||!turn||!run.id){row.append(name,state);list.append(row);return}
     const details=document.createElement('details'),summary=document.createElement('summary'),body=document.createElement('section')
     details.className='chat-command'
     summary.append(name,state)
     body.setAttribute('aria-live','polite')
     details.append(summary,body)
     details.ontoggle=async()=>{
       if(!details.open||body.dataset.requested)return
       body.dataset.requested='true'
       body.textContent='Đang đọc chi tiết lệnh…'
       try{
         const result=await window.pywebview.api.chat_command_details(target.project,target.thread,turn,run.id)
         if(!details.isConnected)return
         if(result.error)throw new Error(result.error)
         const scope=document.createElement('small')
         scope.textContent=['Lượt Codex '+turn.slice(0,8),
           Number.isInteger(result.exitCode)?'Mã thoát '+result.exitCode:null,
           Number.isInteger(result.durationMs)?result.durationMs.toLocaleString('vi-VN')+' ms':null].filter(Boolean).join(' · ')
         body.replaceChildren(scope)
         for(const [label,value,truncated] of [['Lệnh',result.command,result.commandTruncated],
           ['Đầu ra đã lưu',result.output,result.outputTruncated]]){
           const heading=document.createElement('b'),content=document.createElement('pre')
           heading.textContent=label+(truncated?' (đã rút gọn)':'')
           content.textContent=value||'Codex không lưu dữ liệu này.'
           body.append(heading,content)
         }
       }catch(error){
         delete body.dataset.requested
         body.textContent=error.message+' Đóng rồi mở lại để thử lại.'
       }
     }
     list.append(details)
   })
   return list
 }
 window.sessionCommands=({scope,runs})=>{
   const [key,thread,turn,source]=scope
   if(key!==project.key||!thread||!turn||selecting||reloading)return null
   const list=renderRunResults(runs,source==='codex'?{project:key,thread}:null,turn,'Nhật ký phiên')
   list.open=true
   return list
 }
 const runSession=q('#run-session'),runPanel=q('#provider-runs')
 const runSessions={...savedProject.runSessions}
 let runRevision=0,runTimer,runContent=''
 const targetDetails=q('#chat-target-details')
 targetDetails.addEventListener('change',e=>{
   if(e.isTrusted&&['chat-session','claude-session','agy-session'].includes(e.target.id))targetDetails.open=false
 })
 const sessionBadge=q('#chat-target-session')
 const codexBadge=()=>{
   if(provider.value!=='codex')return
   sessionBadge.hidden=false
   sessionBadge.textContent=q('#chat-session-id').textContent||'Codex'
   sessionBadge.title=sessionBadge.textContent
 }
 new MutationObserver(codexBadge).observe(q('#chat-session-id'),{childList:true})
 codexBadge()
 const targetOpen={claude:Boolean(savedProject.claude?.targetsOpen),other:Boolean(savedProject.targetsOpen)}
 let targetMode='other'
 targetDetails.open=targetOpen[targetMode]
 targetDetails.ontoggle=()=>{
   targetOpen[targetMode]=targetDetails.open
   saveChatSoon()
 }
 const agyTargets=q('#agy-targets'),agySession=q('#agy-session'),agyArchive=q('#agy-archive')
 const agyForm=q('#agy-composer'),agyMessages=q('#agy-messages'),agyModel=q('#agy-model')
 const agyText=q('#agy-text'),agySend=q('#agy-send'),agyStatus=q('#agy-status')
 const agyDrafts=new Map(savedProject.agy?.drafts||[])
 let agyThread=savedProject.agy?.thread||'',agySessions=[],agyError='',agyLoading=true
 let agyPending=null,agyNotice=''
 // One renderer for Claude Code and Antigravity. Unchanged content keeps its scroll position.
 const drawnChats=new WeakMap(),openSteps=new Set()
 function drawConversation(box,thread,items,assistant){
   const key=JSON.stringify([thread,items]),before=drawnChats.get(box)
   if(before?.key===key)return
   const source=box===claudeMessages?'claude':'antigravity'
   if(selectedPrompt?.provider===source&&!selectedPrompt.archive){
     if(selectedPrompt.thread!==thread)closePromptChanges()
     else refreshPromptChanges(selectedPrompt)
   }
   const follow=before?.thread!==thread||box.scrollHeight-box.scrollTop-box.clientHeight<24,top=box.scrollTop
   box.replaceChildren(...items.map(item=>{
     const article=document.createElement('article'),name=document.createElement('b'),body=document.createElement('div')
     article.className='chat-message '+item.role
     name.textContent=item.role==='user'?'Bạn':item.name||assistant
     article.append(name)
     if(item.text){
       body.className='chat-prose'
       if(window.messageHtml)body.innerHTML=window.messageHtml(item.text)
       else body.textContent=item.text
       article.append(body)
     }
     if(item.tools?.length){
       const steps=document.createElement('details'),summary=document.createElement('summary'),list=document.createElement('ul')
       const id=thread+':'+item.id,last=item.tools.at(-1),failed=item.tools.filter(step=>step.state==='failed').length
       steps.className='chat-steps'
       steps.open=openSteps.has(id)
       steps.ontoggle=()=>steps.open?openSteps.add(id):openSteps.delete(id)
       summary.textContent=item.tools.length+' thao tác'+(failed?' · '+failed+' lỗi':'')+' · '+last.name+(last.target?' '+last.target:'')
       for(const step of item.tools){
         const row=document.createElement('li'),label=document.createElement('strong'),target=document.createElement('code')
         row.dataset.state=step.state
         label.textContent=step.name+(step.state==='failed'?' · lỗi':'')
         target.textContent=step.target
         row.append(label,target)
         list.append(row)
       }
       steps.append(summary,list)
       article.append(steps)
     }
     if(item.images){
       const label=document.createElement('small')
       label.textContent=item.images+' ảnh đính kèm'
       article.append(label)
     }
     if(item.role==='user'&&item.id!=null){
       const turn=source==='claude'?item.id:item.turn
       const button=reviewButton({...item,turn},{provider:source,project:project.key,thread})
       article.append(reviewLinks(button,{...item,turn},{provider:source,project:project.key,thread}))
       article.onclick=event=>{
         if(!event.target.closest('a,button')&&!window.getSelection()?.toString())button.click()
       }
     }
     return article
   }))
   tailReview(box)
   drawnChats.set(box,{key,thread})
   box.scrollTop=follow?box.scrollHeight:top
 }
 // Reuse the exact prompt controls. No inferred turn or send action on a reply.
 function tailReview(box){
   box.querySelector('.tail-review')?.remove()
   const prompt=Array.from(box.querySelectorAll('.chat-message.user')).at(-1)
   const row=prompt?.querySelector('.review-links')
   const last=box.lastElementChild
   if(!row||!last||last===prompt||!row.dataset.key)return
   const [key,source,id,turn]=JSON.parse(row.dataset.key)
   if(!turn||key!==project.key||source!==provider.value||!id)return
   if(source==='codex'&&last.dataset.reviewTurn!==turn)return
   const footer=document.createElement('div')
   footer.className='tail-review'
   const label=document.createElement('small')
   label.textContent='Lượt · '+turn.slice(-8)
   footer.append(label)
   for(const original of row.querySelectorAll('button')){
     const b=document.createElement('button')
     b.type='button';b.textContent=original.textContent
     b.onclick=()=>{
       if(row.isConnected&&footer.isConnected&&key===project.key&&source===provider.value&&
          !selecting&&!reloading&&row.dataset.key===reviewKey({project:key,provider:source,thread:id,turn})){
         original.click()
       }
     }
     footer.append(b)
   }
   last.append(footer)
 }
 function reviewLinks(button,item,target){
   if(!item.turn||item.local||item.pending)return button
   const row=document.createElement('div')
   row.className='review-links'
   row.dataset.key=reviewKey({...target,turn:item.turn})
   const compare=document.createElement('button')
   compare.type='button'
   compare.textContent='Trước / Sau'
   compare.onclick=()=>openPromptChanges(item,compare,target,null,'7')
   row.append(compare,button)
   setReviewLink(row,!!selectedPrompt&&row.dataset.key===reviewKey(selectedPrompt))
   return row
 }
 function reviewButton(item,target){
   const button=document.createElement('button')
   button.type='button'
   button.className='prompt-changes-link'
   button.textContent='Kết quả'
   button.onclick=()=>openPromptChanges(item,button,target)
   return button
 }
 // Sessions opened in Antigravity IDE are shown as they grow and stay read-only.
 const ideThread=()=>agyThread.startsWith('ide:')?agyThread.slice(4):null
 q('#agy-readonly button').onclick=()=>q('#agy-new').click()
 let agyIde=[],agyIdeMessages=[],agyIdeError='',agyOptions=''
 let agyFollow=savedProject.agy?.follow??!savedProject.agy?.thread
 function drawAgy(){
   if(provider.value==='antigravity'&&!agyArchive.checked)sessionBadge.textContent=agyThread?'Phiên '+agyThread.slice(-8):'Phiên mới'
   const options=[['Tự theo dõi Antigravity IDE','@follow'],['Cuộc trò chuyện mới',''],
     ...agyIde.map(item=>['IDE · '+item.title,'ide:'+item.id]),...agySessions.map(item=>[item.title,item.id])]
   if(agyOptions!==JSON.stringify(options)){
     agyOptions=JSON.stringify(options)
     agySession.replaceChildren(...options.map(([text,value])=>new Option(text,value)))
   }
   const shown=agyFollow?'@follow':agyThread
   if(agySession.value!==shown)agySession.value=shown
   const ide=ideThread(),items=ide?[...agyIdeMessages]:[]
   if(provider.value==='antigravity'&&!agyArchive.checked){
     q('#agy-readonly').hidden=!ide
     q('#agy-readonly span').textContent=agyIdeError||'Phiên IDE · Chỉ xem'
     agyForm.hidden=Boolean(ide)
   }
   if(!ide)for(const [index,turn] of (agySessions.find(item=>item.id===agyThread)?.turns||[]).entries()){
     items.push({role:'user',id:turn.id,turn:turn.id,text:turn.prompt},
       {id:index,role:'assistant',name:turn.model?'Antigravity · '+turn.model:'',text:turn.response})
   }
   if(agyPending?.thread===agyThread)items.push({role:'user',text:agyPending.prompt})
   drawConversation(agyMessages,agyThread,items,'Antigravity')
   agyStatus.textContent=agyPending?'Đang chờ Antigravity trả lời…':
     ide?agyIdeError||'Đang xem phiên trong Antigravity IDE · Chỉ xem. Bấm + Mới để chat tại đây.':
     agyLoading?'Đang tải model…':agyError||agyNotice
   agyText.disabled=Boolean(ide)
   agySend.disabled=Boolean(ide)||agyLoading||Boolean(agyPending)||Boolean(agyError)
 }
 async function pollAgy(version){
   try{
     const asked=ideThread(),data=await window.pywebview.api.antigravity_ide(project.key,asked)
     if(version!==runRevision||selecting||reloading)return
     agyIdeError=data.error||''
     if(data.sessions){
       agyIde=data.sessions
       const newest=agyIde[0]?'ide:'+agyIde[0].id:agySessions[0]?.id
       if(agyFollow&&newest&&newest!==agyThread&&!agyPending&&!agyText.value){
         chooseAgyThread(newest,true)
         return
       }
       if(asked&&asked===ideThread())agyIdeMessages=data.messages
     }
     drawAgy()
   }catch{
     if(version===runRevision){agyIdeError='Không đọc được nhật ký Antigravity IDE.';drawAgy()}
   }finally{
     if(version===runRevision&&!chat.hidden){clearTimeout(runTimer);runTimer=setTimeout(()=>pollAgy(version),2000)}
   }
 }
 function chooseAgyThread(id,follow=false){
   if(selectedPrompt?.provider==='antigravity')closePromptChanges()
   const changed=agyThread!==id
   agyFollow=follow
   agyThread=id
   agyNotice=''
   if(changed)agyIdeMessages=[]
   setInput(agyText,agyDrafts.get(id)||'')
   drawAgy()
   saveChatSoon()
   if(!chat.hidden&&provider.value==='antigravity'&&!agyArchive.checked){clearTimeout(runTimer);pollAgy(runRevision)}
 }
 agyText.value=agyDrafts.get(agyThread)||''
 agyText.oninput=()=>{agyDrafts.set(agyThread,agyText.value);growInput(agyText);saveChatSoon()}
 agyText.onkeydown=event=>{
   if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing&&!event.repeat){
     event.preventDefault()
     if(!agySend.disabled)agyForm.requestSubmit()
   }
 }
 agySession.onchange=()=>agySession.value==='@follow'?chooseAgyThread(agyThread,true):chooseAgyThread(agySession.value)
 q('#agy-new').onclick=()=>{chooseAgyThread('');agyText.focus()}
 agyArchive.onchange=()=>{closePromptChanges();runContent='';readRuns()}
 async function loadAgy(version){
   agyLoading=true
   drawAgy()
   try{
     const data=await window.pywebview.api.antigravity_state(project.key)
     if(version!==runRevision||selecting||reloading)return
     agySessions=data.sessions||[]
     if(agyThread&&!ideThread()&&!agySessions.some(item=>item.id===agyThread))chooseAgyThread('')
     const selected=agyModel.value||savedProject.agy?.model
     agyModel.replaceChildren(new Option('Model mặc định',''),
       ...(data.models||[]).map(item=>new Option(item.label,item.id)))
     if(data.models?.some(item=>item.id===selected))agyModel.value=selected
     agyError=data.error||''
     if(agyFollow&&!agyThread&&!agyIde.length&&!agyPending&&!agyText.value&&agySessions.length)
       chooseAgyThread(agySessions[0].id,true)
   }catch{
     if(version===runRevision)agyError='Không kết nối được với Antigravity CLI.'
   }finally{
     if(version===runRevision){agyLoading=false;drawAgy()}
   }
 }
 agyForm.onsubmit=async event=>{
   event.preventDefault()
   const prompt=agyText.value.trim()
   if(!prompt||agySend.disabled||selecting||reloading)return
   const thread=agyThread,selectedModel=agyModel.value
   agyPending={thread,prompt}
   agyDrafts.delete(thread)
   setInput(agyText,'')
   agyFollow=false
   agyNotice=''
   let failure=''
   drawAgy()
   try{
     const result=await window.pywebview.api.chat_send(
       {provider:'antigravity',project:project.key,thread:thread||null},prompt,selectedModel)
     if(result.error){failure=result.error;return}
     const session=agySessions.find(item=>item.id===result.thread)
     if(session)session.turns.push(result.turn)
     else agySessions.unshift({id:result.thread,title:prompt.replace(/\s+/g,' ').slice(0,72),turns:[result.turn]})
     if(agyThread===thread){
       const next=agyDrafts.get(thread)
       agyDrafts.delete(thread)
       if(next)agyDrafts.set(result.thread,next)
       agyPending=null
       chooseAgyThread(result.thread)
     }
   }catch{
     failure='Mất kết nối. Chưa xác nhận kết quả của lượt Antigravity.'
   }finally{
     agyPending=null
     if(failure){
       agyDrafts.set(thread,joinDrafts(prompt,agyDrafts.get(thread)))
       if(agyThread===thread)setInput(agyText,agyDrafts.get(thread))
     }
     if(failure&&agyThread===thread)agyNotice=failure
     drawAgy()
     saveChatSoon()
   }
 }
 const claudeSession=q('#claude-session'),claudeArchive=q('#claude-archive')
 const claudeForm=q('#claude-composer'),claudeMessages=q('#claude-messages')
 const claudeText=q('#claude-text'),claudeSend=q('#claude-send'),claudeStatus=q('#claude-status')
 const claudeDrafts=new Map(savedProject.claude?.drafts||[])
 const claudeFiles=new Map(savedProject.claude?.files||[])
 const claudeAttach=q('#claude-attach')
 const claudeModel=q('#claude-model'),claudePermission=q('#claude-permission'),modeNote=q('#claude-mode-note')
 claudeModel.value=savedProject.claude?.model||''
 if(claudeModel.selectedIndex<0)claudeModel.value=''
 claudeModel.onchange=()=>saveChatSoon()
 function showClaudeMode(){
   modeNote.textContent=claudePermission.selectedOptions[0]?.dataset.note||''
   modeNote.hidden=!modeNote.textContent
 }
 claudePermission.onchange=showClaudeMode
 const claudeApproval=q('#claude-approval')
 let claudeThread=savedProject.claude?.thread||'',claudePending=null,claudeAvailable=false
 let claudeHistory=[],claudeNotice='',claudeError=''
 let shownClaudeApproval='',claudeTitles={}
 // Follow the newest session, as Codex does, until the user picks one or starts writing.
 let claudeFollow=savedProject.claude?.follow??!savedProject.claude?.thread
 function drawClaudeApproval(request){
   claudeApproval.hidden=!request
   if((request?.token||'')===shownClaudeApproval)return
   shownClaudeApproval=request?.token||''
   claudeApproval.replaceChildren()
   if(!request)return
   const thread=claudeThread
   const append=(tag,value,parent=claudeApproval)=>{
     const element=document.createElement(tag)
     element.textContent=value
     parent.append(element)
     return element
   }
   const {tool,input}=request
   const isCommand=tool==='Bash'||tool==='PowerShell'
   const isEdit=['Edit','Write','MultiEdit','NotebookEdit'].includes(tool)
   append('strong',isCommand?'Claude muốn chạy lệnh':isEdit?'Claude muốn sửa tệp':'Claude yêu cầu quyền · '+tool)
   if(isCommand&&typeof input.command==='string')append('pre',input.command).tabIndex=0
   if(isEdit&&typeof input.file_path==='string')append('code',input.file_path)
   if(tool==='Edit'){
     append('small','Nội dung hiện tại')
     append('pre',input.old_string||'').tabIndex=0
     append('small','Nội dung thay thế')
     append('pre',input.new_string||'').tabIndex=0
   }
   if(tool==='Write'&&typeof input.content==='string')append('pre',input.content).tabIndex=0
   const details=append('details','')
   details.open=!isCommand&&!isEdit||tool==='MultiEdit'||tool==='NotebookEdit'
   append('summary','Thông số thao tác',details)
   append('pre',JSON.stringify(input,null,2),details).tabIndex=0
   const feedback=append('p','')
   feedback.setAttribute('role','status')
   const actions=append('div','')
   for(const [decision,label] of [['deny','Từ chối'],['allow','Cho phép lần này']]){
     const button=append('button',label,actions)
     button.type='button'
     button.onclick=async()=>{
       if(claudeThread!==thread||selecting||reloading||provider.value!=='claude')return
       for(const control of actions.children)control.disabled=true
       try{
         const ok=await window.pywebview.api.claude_approval(project.key,thread||null,decision,request.token)
         if(ok){
           if(shownClaudeApproval===request.token)drawClaudeApproval(null)
           if(!chat.hidden&&provider.value==='claude'&&!selecting&&!reloading)readRuns()
           return
         }
         feedback.textContent='Yêu cầu này đã đổi hoặc hết hạn.'
       }catch{
         feedback.textContent='Chưa xác nhận được quyết định. Hãy kiểm tra lại yêu cầu.'
       }
       for(const control of actions.children)control.disabled=false
     }
   }
 }
 claudeText.value=claudeDrafts.get(claudeThread)||''
 claudeText.oninput=()=>{claudeDrafts.set(claudeThread,claudeText.value);growInput(claudeText);saveChatSoon()}
 function addClaudeImages(id,paths){
   const before=claudeFiles.get(id)||[]
   const added=[...new Set([...before,...paths])]
   if(added.length>4||!added.every(imageFile))throw Error()
   claudeFiles.set(id,added)
 }
 claudeText.onpaste=async event=>{
   const images=[...(event.clipboardData?.files||[])].filter(file=>file.type.startsWith('image/'))
   if(!images.length)return
   event.preventDefault()
   if(claudePending)return
   const id=claudeThread
   pasting++
   claudeSend.disabled=true
   try{
     if((claudeFiles.get(id)?.length||0)+images.length>4)throw Error()
     for(const image of images)addClaudeImages(id,[await savePastedImage(image,5*1024*1024)])
     claudeNotice=''
   }catch{
     if(claudeThread===id)claudeNotice='Dùng tối đa 4 ảnh PNG, JPEG hoặc WebP, mỗi ảnh tối đa 5 MiB.'
   }finally{
     pasting--
     drawClaude()
     saveChatSoon()
   }
 }
 claudeAttach.onclick=async()=>{
   const id=claudeThread
   try{
     addClaudeImages(id,await window.pywebview.api.chat_files())
     claudeNotice=''
   }catch{
     if(claudeThread===id)claudeNotice='Chọn tối đa 4 ảnh PNG, JPEG hoặc WebP.'
   }
   drawClaude()
   saveChatSoon()
 }
 claudeText.onkeydown=event=>{
   if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing&&!event.repeat){
     event.preventDefault()
     if(!claudeSend.disabled)claudeForm.requestSubmit()
   }
 }
 function drawClaude(){
   const sessionSummary=q('#chat-target-session')
   sessionSummary.textContent=claudeArchive.checked?'Nhật ký lệnh':
     (claudeFollow?'Tự theo dõi · ':'')+(claudeThread?claudeTitles[claudeThread]||'Phiên '+claudeThread.slice(-8):'Phiên mới')
   sessionSummary.title=claudeThread
   const conversation=[...claudeHistory]
   if(claudePending?.thread===claudeThread&&!conversation.some(item=>
     item.role==='user'&&item.text===claudePending.prompt&&!claudePending.seen.has(item.id))){
     conversation.push({role:'user',text:claudePending.prompt})
   }
   drawConversation(claudeMessages,claudeThread,conversation,'Claude Code')
   q('#claude-stop').hidden=!claudePending
   const attachments=claudeFiles.get(claudeThread)||[]
   q('#claude-files').replaceChildren(...attachments.map(file=>{
     const chip=document.createElement('button')
     chip.type='button'
     chip.textContent=file.split(/[\\/]/).pop()+' ×'
     chip.disabled=Boolean(claudePending)
     chip.onclick=()=>{
       claudeFiles.set(claudeThread,attachments.filter(item=>item!==file))
       drawClaude()
       saveChatSoon()
     }
     return chip
   }))
   claudeAttach.disabled=Boolean(claudePending)
   claudeModel.disabled=claudePermission.disabled=Boolean(claudePending)
   claudeSend.disabled=!claudeAvailable||Boolean(claudePending)||Boolean(claudeError)||pasting>0
   claudeStatus.textContent=claudePending?'Đang chờ Claude Code trả lời…':claudeNotice||claudeError||
     (claudeAvailable?'':'Chưa tìm thấy Claude Code CLI.')
 }
 function chooseClaudeThread(id,follow=false){
   if(selectedPrompt?.provider==='claude')closePromptChanges()
   if(id!==claudeThread||!id){
     claudePermission.value='default'
     showClaudeMode()
   }
   claudeFollow=follow
   drawClaudeApproval(null)
   claudeThread=id
   claudeHistory=[]
   claudeNotice=claudeError=''
   setInput(claudeText,claudeDrafts.get(id)||'')
   drawClaude()
   saveChatSoon()
   readRuns()
 }
 claudeSession.onchange=()=>claudeSession.value==='@follow'?chooseClaudeThread(claudeThread,true):chooseClaudeThread(claudeSession.value)
 q('#claude-new').onclick=()=>{claudeSession.value='';chooseClaudeThread('');claudeText.focus()}
 q('#claude-stop').onclick=async()=>{
   const button=q('#claude-stop')
   button.disabled=true
   try{
     if(await window.pywebview.api.claude_stop(project.key))claudeStatus.textContent='Đang dừng Claude Code…'
   }catch{claudeStatus.textContent='Chưa gửi được yêu cầu dừng.'}
   finally{button.disabled=false}
 }
 claudeArchive.onchange=()=>{closePromptChanges();runContent='';readRuns()}
 async function loadClaude(version){
   try{
     const data=await window.pywebview.api.claude_state(project.key,claudeThread||null)
     if(version!==runRevision||selecting||reloading)return
     if(data.sessions){
       const newest=data.sessions[0]
       if(claudeFollow&&newest&&newest!==claudeThread&&!claudePending&&!pasting&&!claudeText.value&&!claudeFiles.get(claudeThread)?.length){
         chooseClaudeThread(newest,true)
         return
       }
       const ids=new Set(data.sessions)
       if(claudeThread)ids.add(claudeThread)
       claudeTitles=data.titles||{}
       const key=JSON.stringify([...ids].map(id=>[id,claudeTitles[id]]))
       if(claudeSession.dataset.sessions!==key){
         claudeSession.replaceChildren(new Option('Tự theo dõi phiên mới nhất','@follow'),new Option('Cuộc trò chuyện mới',''),
           ...Array.from(ids,id=>new Option((claudeTitles[id]||'Phiên')+' · '+id.slice(-8),id)))
         claudeSession.dataset.sessions=key
       }
       const shown=claudeFollow?'@follow':claudeThread
       if(claudeSession.value!==shown)claudeSession.value=shown
       if(data.messages.length||!data.error)claudeHistory=data.messages
     }
     claudeAvailable=data.available
     claudeError=data.error||''
     drawClaudeApproval(data.approval)
   }catch{
     if(version===runRevision)claudeError='Không đọc được phiên Claude Code.'
   }finally{
     if(version===runRevision){
       drawClaude()
       if(!chat.hidden)runTimer=setTimeout(readRuns,claudePending?450:2000)
     }
   }
 }
 claudeForm.onsubmit=async event=>{
   event.preventDefault()
   const prompt=claudeText.value.trim()
   if(!prompt||claudeSend.disabled||selecting||reloading)return
   const target=claudeThread
   claudeFollow=false
   claudeNotice=''
   claudePending={thread:target,prompt,seen:new Set(claudeHistory.map(item=>item.id))}
   claudeDrafts.delete(target)
   setInput(claudeText,'')
   let failed=true
   drawClaude()
   readRuns()
   try{
     const result=await window.pywebview.api.chat_send({
       provider:'claude',project:project.key,thread:target||null,permissionMode:claudePermission.value
     },prompt,claudeModel.value,claudeFiles.get(target)||[])
     failed=Boolean(result.error)
     if(result.stopped)result.error=''
     if(!failed)claudeFiles.delete(target)
     if(claudeThread!==target||selecting||reloading)return
     if(result.thread&&(!result.error||target)){
       const next=claudeDrafts.get(target)
       if(next&&target!==result.thread){claudeDrafts.delete(target);claudeDrafts.set(result.thread,next)}
       claudeThread=result.thread
       if(!result.error&&result.response&&!claudeHistory.some(item=>item.role==='assistant'&&item.text===result.response&&!claudePending.seen.has(item.id))){
         if(!claudeHistory.some(item=>item.role==='user'&&item.text===prompt&&!claudePending.seen.has(item.id)))
           claudeHistory.push({role:'user',text:prompt})
         claudeHistory.push({role:'assistant',text:result.response})
       }
     }
     claudeNotice=result.error||(result.stopped?'Đã dừng lượt này. Thay đổi đã lưu trước đó vẫn còn.':result.denied?'Claude Code đã trả lời. Một số thao tác chưa được cấp quyền nên không chạy.':'')
   }catch{
     if(claudeThread===target)claudeNotice='Mất kết nối. Hãy xem nhật ký trước khi gửi lại.'
   }finally{
     claudePending=null
     if(failed)claudeDrafts.set(target,joinDrafts(prompt,claudeDrafts.get(target)))
     if(failed&&claudeThread===target)setInput(claudeText,claudeDrafts.get(target))
     drawClaudeApproval(null)
     drawClaude()
     saveChatSoon()
     if(!chat.hidden&&provider.value==='claude'&&!selecting&&!reloading)readRuns()
   }
 }
 async function readRuns(){
   clearTimeout(runTimer)
   const source=provider.value,version=++runRevision
   const session=runSessions[source]||null
   const agy=source==='antigravity',live=agy&&!agyArchive.checked
   const claude=source==='claude',claudeLive=claude&&!claudeArchive.checked
   const readonly=claude&&!claudeLive||agy&&!live
   targetMode=claude?'claude':'other'
   targetDetails.open=targetOpen[targetMode]
   sessionBadge.hidden=false
   if(source==='codex')codexBadge()
   if(agy)sessionBadge.textContent=live?(agyThread?'Phiên '+agyThread.slice(-8):'Phiên mới'):'Nhật ký lệnh'
   if(claude)drawClaude()
   chat.classList.toggle('reading-runs',source!=='codex')
   agyTargets.hidden=!agy
   q('#claude-targets').hidden=!claude
   claudeMessages.hidden=claudeForm.hidden=!claudeLive
   claudeSession.closest('.chat-session-select').hidden=!claudeLive
   agyMessages.hidden=!live
   agyForm.hidden=!live||Boolean(ideThread())
   q('#agy-readonly').hidden=!live||!ideThread()
   agySession.closest('.chat-session-select').hidden=!live
   if(claudeLive)growInput(claudeText)
   if(live)growInput(agyText)
   runPanel.hidden=q('#run-session-label').hidden=!readonly
   const refresh=q('#chat-reconnect')
   refresh.title=readonly?'Đọc lại nhật ký':claudeLive?'Kết nối lại với Claude Code':live?'Kết nối lại với Antigravity':'Kết nối lại với Codex'
   refresh.setAttribute('aria-label',refresh.title)
   if(!readonly){
     runPanel.replaceChildren();runContent=''
     if(live)await Promise.all([pollAgy(version),agyPending?null:loadAgy(version)])
     if(claudeLive)await loadClaude(version)
     return
   }
   if(!runContent)runPanel.textContent='Đang đọc nhật ký…'
   try{
     const data=await window.pywebview.api.chat_run_history(project.key,source,session)
     if(version!==runRevision||selecting||reloading)return
     if(data.error){runPanel.textContent=data.error;runContent='';return}
     const archiveThread=agy?'ide:'+data.session:data.session
     if(selectedPrompt?.archive){
       if(selectedPrompt.thread!==archiveThread)closePromptChanges()
       else refreshPromptChanges(selectedPrompt)
     }
     const content=JSON.stringify([source,session,data])
     if(runContent===content)return
     const currentSession=runSession.value
     runSession.replaceChildren(new Option('Tự theo dõi'+(!session&&data.session?' · '+data.session.slice(-8):''),''),
       ...data.sessions.map(id=>new Option('Phiên · '+id.slice(-8),id)))
     if(session&&!data.sessions.includes(session))runSession.add(new Option('Phiên không còn khả dụng · '+session.slice(-8),session))
     runSession.value=session||''
     const follow=!runContent||currentSession!==runSession.value||runPanel.scrollHeight-runPanel.scrollTop-runPanel.clientHeight<24
     const top=runPanel.scrollTop
     runPanel.textContent=data.sessions.length?data.turns.length+' lượt gần nhất · Chỉ đọc':'Chưa có nhật ký cho dự án này.'
     if(session&&!data.session)runPanel.textContent='Phiên đã chọn không khả dụng trong dự án này.'
     if(data.session&&!data.turns.length)runPanel.textContent='Chưa tìm thấy lượt có đủ thông tin trong phiên.'
     for(const item of data.turns){
       const article=document.createElement('article'),body=document.createElement('p')
       article.dataset.turn=item.id
       body.textContent=item.text
       article.append(body)
       article.append(reviewButton({...item,turn:item.id},{provider:source,project:project.key,thread:archiveThread,archive:true}))
       if(item.runs.length)article.append(renderRunResults(item.runs))
       else article.append('Chưa ghi nhận lệnh cho lượt này.')
       runPanel.append(article)
     }
     runPanel.scrollTop=follow?runPanel.scrollHeight:top
     runContent=content
   }catch{if(version===runRevision){runPanel.textContent='Không đọc được nhật ký.';runContent=''}}
   finally{if(version===runRevision&&!chat.hidden)runTimer=setTimeout(readRuns,4500)}
 }
 provider.onchange=()=>{
   closePromptChanges()
   saveChatSoon()
   clearTimeout(timer)
   ++revision
   runContent=''
   runSession.replaceChildren()
   readRuns()
   if(provider.value==='codex'&&!chat.hidden){
     refreshChatSessions(revision)
     if(pinnedThread===newChat)showNewChat()
     else load(revision)
   }
 }
 runSession.onchange=()=>{closePromptChanges();runSessions[provider.value]=runSession.value;runContent='';readRuns()}
 function revealResponse(body,text,follow){
   const html=body.innerHTML
   const parts=typeof Intl.Segmenter==='function'
     ?[...new Intl.Segmenter('vi',{granularity:'grapheme'}).segment(text)].map(part=>part.segment)
     :Array.from(text)
   const duration=Math.min(1600,Math.max(180,parts.length*9))
   body.classList.add('chat-revealing')
   body.textContent=''
   let start,count=0
   const frame=now=>{
     if(!body.isConnected)return
     start??=now
     const next=Math.min(parts.length,Math.max(1,Math.ceil((now-start)/duration*parts.length)))
     const stick=follow&&atBottom()
     if(next>count){body.append(parts.slice(count,next).join(''));count=next}
     if(count===parts.length){
       body.innerHTML=html
       body.classList.remove('chat-revealing')
     }else setTimeout(()=>frame(performance.now()),24)
     if(stick)messages.scrollTop=messages.scrollHeight
   }
   setTimeout(()=>frame(performance.now()),24)
 }
 function renderChat(force=false){
     const pending=outgoing.get(thread)
     const conversation=pending&&!pending.seen?[...history,{role:'user',text:pending.payload,local:true,waiting:pending.waiting}]:history
     const keys=conversation.map(item=>JSON.stringify([thread,item]))
     let keep=0
     while(keep<keys.length&&keys[keep]===rendered[keep]&&messages.children[keep])keep++
     if(keep===keys.length&&keep===rendered.length)return
     const follow=force||!rendered.length||atBottom()
     const target={provider:'codex',project:project.key,thread}
     const visibleIds=new Set([...messages.children].map(article=>article.dataset.messageId))
     const newest=conversation.at(-1)
     const reveal=rendered.length>0&&newest?.role==='codex'&&newest.id&&newest.text&&
       newest.text.length<=20000&&!visibleIds.has(newest.id)&&liveResponseItem!==newest.id&&
       !matchMedia('(prefers-reduced-motion: reduce)').matches?newest:null
     let revealBody
     const items=conversation.slice(keep).map(item=>{
       const article=document.createElement('article'),name=document.createElement('b'),body=document.createElement('div')
       article.className='chat-message '+item.role
       article.dataset.messageId=item.id||''
       article.dataset.thread=target.thread||''
       article.dataset.reviewTurn=item.turn||''
       name.textContent=item.local?(item.waiting?'Bạn · Chờ lượt trước':'Bạn · Đang gửi…'):item.pending?'Bạn · Đang chờ xử lý':item.role==='user'?'Bạn':'Codex'
       body.className='chat-prose'
       if(window.messageHtml)body.innerHTML=window.messageHtml(item.text)
       else body.textContent=item.text
       if(item.local||item.pending)article.append(name)
       if(item.images?.length)article.append(renderChatImages(item,target))
       if(item.text)article.append(body)
       if(item===reveal)revealBody=body
       if(item.role==='user'){
         const changes=reviewButton(item,target)
         article.onclick=event=>{
           if(!event.target.closest('a,button')&&!window.getSelection()?.toString())(article.querySelector('.review-links button')||changes).click()
         }
         article.append(reviewLinks(changes,item,target))
       }
       if(item.role==='codex'){
         if(item.changes?.files.length)article.append(renderChatChanges(item,target))
         const copy=document.createElement('button')
         copy.type='button';copy.className='copy-response'
         copy.title='Sao chép phản hồi';copy.setAttribute('aria-label',copy.title)
         copy.textContent='Sao chép'
         copy.onclick=async()=>{
           try{await navigator.clipboard.writeText(item.text);copy.textContent='Đã sao chép'}
           catch{copy.textContent='Không sao chép được'}
           setTimeout(()=>{copy.textContent='Sao chép'},1500)
         }
         article.append(copy)
         if(project.root.split(/[\\/]/).at(-1)?.toLowerCase()==='codebranch'){
           const actions=document.createElement('div')
           actions.className='chat-response-actions'
           const trace=document.createElement('button')
           trace.type='button'
           trace.className='chat-python-trace'
           trace.textContent='Luồng mở diff'
           trace.setAttribute('aria-expanded','false')
           const preview=document.createElement('div')
           preview.hidden=true
           trace.onclick=async()=>{
             preview.hidden=!preview.hidden
             trace.setAttribute('aria-expanded',String(!preview.hidden))
             if(preview.hidden||preview.dataset.loaded)return
             preview.dataset.loaded='true'
             preview.textContent='Đang đọc lời gọi Python…'
             try{
               const result=await window.pywebview.api.business_flows(target.project)
               const matches=(result.flows||[]).filter(flow=>flow.bridge==='pywebview'&&
                 flow.fn==='chat_prompt_changes'&&flow.request.file==='app.js')
               if(matches.length!==1)throw Error()
               preview.textContent=''
               window.createPythonCallPreview(preview,matches[0])
             }catch{
               delete preview.dataset.loaded
               preview.textContent='Chưa xác định được luồng mở diff cho dự án đang chọn.'
             }
           }
           actions.append(copy,trace)
           article.append(actions,preview)
         }
       }
       if(item.runs?.length){article.dataset.turn=item.turn;article.append(renderRunResults(item.runs,target,item.turn))}
       return article
     })
     while(messages.children.length>keep){
       const last=messages.lastElementChild
       last.querySelectorAll('.chat-image-list button').forEach(button=>loadImages.unobserve(button))
       last.remove()
     }
     messages.append(...items)
     if(revealBody)revealResponse(revealBody,reveal.text,follow)
     tailReview(messages)
     if(follow)messages.scrollTop=messages.scrollHeight
     latestChat.hidden=follow||atBottom()
     rendered=keys
 }
 const reconnect=q('#chat-reconnect')
 reconnect.onclick=async()=>{
   if(provider.value!=='codex')return readRuns()
   clearTimeout(timer)
   reconnect.disabled=true
   reconnect.setAttribute('aria-busy','true')
   feedback.textContent='Đang kết nối lại…'
   blocked=true;send.disabled=true
   try{await load(++revision)}finally{
     reconnect.disabled=false
     reconnect.removeAttribute('aria-busy')
   }
 }
 const stopChat=q('#chat-stop')
 stopChat.onclick=async()=>{
   const id=thread,key=project.key
   try{
     if(await window.pywebview.api.chat_interrupt(key,id)&&id===thread&&key===project.key){
       stopChat.hidden=true
       feedback.textContent='Đã yêu cầu Codex dừng lượt…'
     }
   }catch{}
 }
 const responsePreview=document.createElement('article')
 responsePreview.className='chat-message codex'
 responsePreview.hidden=true
 const responseText=document.createElement('div')
 responseText.className='chat-prose'
 responseText.style.whiteSpace='pre-wrap'
 responsePreview.append(responseText)
 let previewBusy=false,previewThread=null,liveResponseItem=null
 setInterval(async()=>{
   const key=project.key,id=thread,current=revision
   if(previewThread!==id||chat.hidden||provider.value!=='codex'){
     responsePreview.remove()
     stopChat.hidden=true
     responseText.textContent=''
     if(previewThread!==id)liveResponseItem=null
     previewThread=id
   }
   if(previewBusy||chat.hidden||provider.value!=='codex'||!outgoing.has(id)||selecting||reloading)return
   previewBusy=true
   try{
     const data=await window.pywebview.api.chat_response_preview(key,id)
     if(current!==revision||key!==project.key||id!==thread||chat.hidden||
        provider.value!=='codex'||!outgoing.has(id)||selecting||reloading)return
     stopChat.hidden=!data?.canStop
     if(!data?.text)return
     const saved=history.find(item=>item.id===data.item&&item.turn===data.turn)
     if(saved?.text===data.text){responsePreview.remove();return}
     const follow=atBottom()
     liveResponseItem=data.item
     responseText.textContent=data.text
     responsePreview.hidden=false
     messages.append(responsePreview)
     if(follow)messages.scrollTop=messages.scrollHeight
   }catch{}finally{previewBusy=false}
 },120)
 async function load(version,cursor=null,until=Date.now()+15000){
   if(version!==revision)return
   if(selecting||reloading){
     timer=setTimeout(()=>load(version),250)
     return
   }
   let delay=1200,next=null
   if(Date.now()>=nextSessionRefresh)refreshChatSessions(version)
   const expected=pinnedThread
   try{
     const data=await window.pywebview.api.chat_history(expected,cursor,project.key)
     if(version!==revision||expected!==pinnedThread||selecting||reloading)return
     if(data.cursor){
       delay=40
       next=data.cursor
     }
     if(data.unchanged)return
     if(data.error){
       send.disabled=true
       blocked=true;feedback.textContent=data.error
       if(data.noSession&&!pinnedThread&&!thread){
         const start=document.createElement('button')
         start.type='button'
         start.textContent='+ Mới'
         start.onclick=()=>q('#chat-new').click()
         feedback.append(' ',start)
       }
       return
     }
     const changed=thread!==data.threadId
     if(changed&&selectedPrompt?.provider==='codex')closePromptChanges()
     thread=data.threadId
     if(changed){
       rendered=[]
       loadImages.disconnect()
       messages.replaceChildren()
       refreshChatSessions(version)
     }
     switchDraft(thread)
     const waiting=data.pending||[]
     q('#chat-title').title='Phiên '+thread.slice(-8)
     q('#chat-session-id').textContent='Codex · '+thread.slice(-8)
     q('#chat-session-id').title=thread
     if(launchTarget)launchThread.hidden=launchTarget.thread===thread&&launchTarget.project===project.key
     if(sessions.options?.[0]&&!sessions.value)sessions.options[0].text='Tự theo dõi · '+thread.slice(-8)
     const sending=outgoing.get(thread)
     activeCodexThread=data.active?thread:null
     blocked=!!data.imported||data.pending===null
     external.disabled=false;send.disabled=!!sending||blocked||selecting
     send.title='Gửi tới Codex · '+thread.slice(-8)
     send.setAttribute('aria-label',send.title)
     recover.hidden=!recovery.has(thread)
     history=[...data.messages,...waiting]
     if(sending){
       const imageCount=sending.draft.files.filter(imageFile).length
       if(data.messages.some(m=>m.role==='user'&&!sending.previous.has(m.id)&&
         m.text.trim()===sending.payload&&(m.images?.length||0)===imageCount))sending.seen=true
       feedback.textContent=sending.seen?'Codex đã nhận tin · Đang xử lý…':sending.waiting?'Đang chờ lượt trước kết thúc…':'Đang gửi…'
     }
     if(!sending){
       input.disabled=data.imported
       feedback.textContent=waiting.length?'Còn '+waiting.length+' tin trong hàng đợi Codex · Chưa xử lý':
         data.imported?'Lịch sử nhập từ bên ngoài · Chỉ xem.':data.pending===null?'Không đọc được trạng thái hàng đợi.':sendErrors.get(thread)||''
     }
     if(reconnect.disabled&&!feedback.textContent){
       feedback.textContent='Đã đồng bộ phiên Codex'
       setTimeout(()=>{if(feedback.textContent==='Đã đồng bộ phiên Codex')feedback.textContent=''},2200)
     }
     renderChat()
     if(selectedPrompt?.turn&&selectedPrompt.thread===thread)refreshPromptChanges(selectedPrompt)
   }catch{
     if(version===revision&&!outgoing.has(thread))feedback.textContent='Không đọc được cuộc chat. Đang thử kết nối lại…'
   }finally{
     if(version===revision)timer=setTimeout(()=>Date.now()>until?load(version):load(version,next,until),delay)
   }
 }
 toggle.onclick=()=>setOpen(chat.hidden)
 q('#chat-close').onclick=()=>setOpen(false)
 external.onclick=async()=>{
   if(!await window.pywebview.api.chat_open(thread))feedback.textContent='Không mở được phiên này trong Codex.'
 }
 composer.onsubmit=async event=>{
   event.preventDefault()
   const message=input.value.trim(),id=thread
   if(pasting){feedback.textContent='Ảnh đang được lưu. Chờ ảnh hiện trong bản nháp rồi gửi.';return}
   if(!id||id!==draftThread){feedback.textContent='Chat đang đồng bộ phiên. Bản nháp chưa gửi.';return}
   if(!message&&!files.some(imageFile)){feedback.textContent='Nhập tin nhắn hoặc đính kèm ảnh.';return}
   if(outgoing.has(id)){
     feedback.textContent='Đang xử lý tin trước. Bản nháp mới chưa gửi.'
     return
   }
   if(send.disabled||blocked||selecting){
     if(!feedback.textContent)feedback.textContent='Chat chưa sẵn sàng gửi. Bản nháp được giữ.'
     return
   }
   if(provider.value!=='codex')return
   pinChatThread(id)
   const target={provider:provider.value,project:project.key,thread:id===newChat?null:id}
   const draft={text:input.value,files:[...files],model:chosenModel,effort:chosenEffort}
   if(chosenEffort)target.effort=chosenEffort
   const references=files.filter(file=>!imageFile(file))
   const pending={draft,waiting:activeCodexThread===id,previous:new Set(history.map(m=>m.id)),payload:message+(references.length?'\n\nTệp tham chiếu trên máy này:\n'+references.join('\n'):'')}
   const comparison=window.takeComparison(target)
   outgoing.set(id,pending)
   drafts.delete(id)
   send.disabled=true;sendErrors.delete(id)
   input.value='';input.style.height='';files=[];drawFiles()
   feedback.textContent=id===newChat?'Đang tạo cuộc trò chuyện…':pending.waiting?'Đang chờ lượt trước kết thúc…':'Đang gửi…'
   renderChat(true);input.focus()
   const approval=q('#chat-file-approval')
   let finished=false, displayed=null
   const appendApproval=(tag,text)=>{
     const element=document.createElement(tag)
     element.textContent=text
     approval.append(element)
     return element
   }
   async function refreshApproval(){
     try{
       const request=await window.pywebview.api.chat_file_approval(target.project,target.thread)
       if(finished)return
       approval.hidden=!request||draftThread!==id
       if(!request||request.token===displayed)return
       displayed=request.token
       approval.replaceChildren()
       appendApproval('strong','Codex yêu cầu duyệt thay đổi tệp')
       if(request.reason)appendApproval('p',request.reason)
       for(const change of request.changes){
         appendApproval('code',change.path)
         const patch=appendApproval('pre',change.diff)
         patch.tabIndex=0
       }
       if(!request.canAccept)appendApproval('p','Chưa có patch trong phạm vi dự án để duyệt.')
       for(const [decision,label] of [['accept','Cho phép lần này'],['decline','Từ chối']]){
         const button=appendApproval('button',label)
         button.type='button'
         button.disabled=decision==='accept'&&!request.canAccept
         button.onclick=async()=>{
           if(draftThread!==id)return
           const ok=await window.pywebview.api.chat_file_approval(target.project,target.thread,decision,request.token)
           if(ok)approval.hidden=true
         }
       }
     }catch{}finally{if(!finished)setTimeout(refreshApproval,450)}
   }
   refreshApproval()
   let result
   try{
     result=await window.pywebview.api.chat_send(target,message,draft.model,draft.files)
   }catch{
     result={error:'Chưa xác nhận đã gửi. Kiểm tra trong Codex trước khi thử lại.'}
   }
   finished=true
   if(!pending.waiting&&result?.completed&&result.threadId&&result.turnId&&
      !selecting&&!reloading&&provider.value===target.provider&&project.key===target.project&&thread===id)
     window.finishComparison(target,result,comparison)
   approval.hidden=true
   outgoing.delete(id)
   if(previewThread===id){responsePreview.remove();stopChat.hidden=true}
   saveChatSoon()
   const current=id===thread&&id===draftThread
   if(id===newChat&&result?.threadId){
     const next=result.threadId
     const continuation=current?{text:input.value,files,model:chosenModel,effort:chosenEffort}:drafts.get(id)
     if(!result.sent&&!result.completed&&!pending.seen){
       if(continuation?.text||continuation?.files.length){
         drafts.set(next,continuation)
         recovery.set(next,draft)
       }else drafts.set(next,draft)
     }else if(continuation)drafts.set(next,continuation)
     drafts.delete(id)
     if(current){input.value='';files=[];draftThread=null}
     if(!result.completed)sendErrors.set(next,result.error)
     if(pinnedThread===id){
       pinChatThread(next)
       if(!chat.hidden)sessions.onchange()
     }
     return
   }
   if(!result?.completed&&!result?.sent&&!pending.seen){
     if(id===draftThread&&!input.value&&!files.length){
       input.value=draft.text;files=draft.files;restoreModel(draft);drawFiles()
     }else recovery.set(id,draft)
   }
   if(!result?.completed&&!pending.seen&&!result?.queued)sendErrors.set(id,result?.error||'Chưa xác nhận được kết quả.')
   if(!current||chat.hidden)return
   recover.hidden=!recovery.has(id)
   send.disabled=blocked
   if(id===newChat){
     showNewChat()
   }else if(result?.completed||pending.seen||result?.sent){
     feedback.textContent=result?.queued?'Đã xếp hàng theo model của phiên · Đang đồng bộ…':'Đang đồng bộ kết quả…'
     clearTimeout(timer);load(++revision)
   }else{
     renderChat()
     feedback.textContent=sendErrors.get(id)
   }
 }
 syncChatProjects(project)
 const preferredProvider=savedProject.provider||savedChat.provider
 if(['claude','antigravity'].includes(preferredProvider)){
   provider.value=preferredProvider
   if(!window.initialChat)readRuns()
 }
 if(window.initialChat){window.initialChat=false;setOpen(true)}
}

const input=q('input'),drawer=q('.drawer')
input.oninput=()=>{const t=input.value.trim().toLowerCase();drawer.hidden=!t;drawer.replaceChildren();if(!t)return
 const found=leaves.filter(n=>n.name.toLowerCase().includes(t))
 const files=project.files.filter(([p])=>p.toLowerCase().includes(t))
 drawer.textContent=found.length+' hàm · '+files.length+' tệp'
 for(const run of q('#history-list').querySelectorAll('button')){
   if(!(run.textContent+' '+run.title).toLowerCase().includes(t))continue
   const b=document.createElement('button')
   b.textContent=run.title
   b.onclick=()=>{if(mode!=='stream')switchTo('stream');run.click();input.value='';drawer.hidden=true}
   drawer.append(b)
 }
 for(const [file] of files.slice(0,15)){
   const button=document.createElement('button');button.textContent=file
   button.onclick=()=>{window.findFile(file);input.value=''}
   drawer.append(button)
 }
 for(const n of found.slice(0,60)){let b=document.createElement('button');b.textContent=n.name+' · '+n.row[0]+':'+n.row[2];b.onclick=()=>{revealFile(project.prefix+n.row[0],n);input.value=''};drawer.append(b)}}
q('#collapse').onclick=()=>setSidebar(root.classList.contains('compact'))
const quickChat=q('#quick-chat')
const syncQuickChat=()=>{quickChat.hidden=q('#chat-toggle').hidden||!q('#codex-chat').hidden}
quickChat.onclick=()=>q('#chat-toggle').click()
for(const el of [q('#chat-toggle'),q('#codex-chat')])new MutationObserver(syncQuickChat).observe(el,{attributeFilter:['hidden']})
syncQuickChat()
const topToolsToggle=q('#toggle-top-tools')
function setTopTools(open){
 preserveGraphCenter(()=>root.classList.toggle('top-tools-open',open))
 const label=open?'Thu thanh công cụ':'Mở thanh công cụ'
 topToolsToggle.title=label
 topToolsToggle.setAttribute('aria-label',label)
 topToolsToggle.setAttribute('aria-expanded',String(open))
}
// Give the whole window to the diagram; Escape or the same button brings the bars back.
const mapFocus=q('#map-focus')
function setMapFocus(on){
 root.classList.toggle('map-focus',on)
 mapFocus.setAttribute('aria-pressed',String(on))
 mapFocus.querySelector('span').textContent=on?'Thu lại':'Phóng to'
}
mapFocus.onclick=()=>setMapFocus(!root.classList.contains('map-focus'))
topToolsToggle.onclick=()=>setTopTools(!root.classList.contains('top-tools-open'))

q('#expand').onclick=()=>{
  if(mode==='stream'){canvas.reset();z=Math.max(.08,Math.min(1.05,(f.clientWidth-32)/W,(f.clientHeight-50)/H));x=(f.clientWidth-W*z)/2;y=(f.clientHeight-H*z)/2;render();return}
  canvas.reset();openedFolders.clear();openedFolders.add('')
  function fold(node){if(node.children){node.open=node===overview;node.children.forEach(fold)}}
  fold(overview);switchTo(mode)
}
document.addEventListener('keydown',e=>{
  if(q('dialog[open]'))return
  if(mode==='stream'&&(e.ctrlKey||e.metaKey)&&['+','=','-','0'].includes(e.key)&&!e.target.closest('input,textarea,select,[contenteditable]')){
    e.preventDefault()
    const i=e.key==='-'?0:e.key==='0'?1:2
    const tools=layer===1&&layerHost.hidden?q('.zoom'):detailZoom.hidden?q('.map-tools'):detailZoom
    tools?.querySelectorAll('button')[i]?.click()
    return
  }
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){
    e.preventDefault()
    if(layerHost.querySelector('.unified-map'))setTopTools(true)
    setMapFocus(false)
    input.focus()
    input.select()
  }
  if(e.key==='Escape'){
    if(root.classList.contains('map-focus')){setMapFocus(false);return}
    drawer.hidden=true
    if(mode!=='stream')panel.hidden=true
    else if(root.classList.contains('inspector-open')){setInspector(false);q('#more-flow').focus()}
    input.blur()
  }
})
document.addEventListener('pointerdown',e=>{
 if(!e.target.closest('.search,.drawer'))drawer.hidden=true
})
function goHome(){
 ++requestNumber
 window.closeAudit?.();window.closePromptReview?.()
 // The top bar is the only way back, so keep it open on the project map.
 setTopTools(true)
 switchTo('home')
}
function goLive(){window.closeAudit?.();restoreLive();window.closePromptReview?.();tracking=true;pinned=null;selectedRun=null;frozen=false;switchTo('stream');trackingUI();followTrace()}
root.querySelectorAll('[data-nav]').forEach(button=>button.onclick=()=>{
 const to=button.dataset.nav
 if(to==='people'){q('#prefs').close();q('#agents').showModal()}
 else if(to==='home')goHome()
 else goLive()
})
q('#run-search').addEventListener('input',()=>{if(mode==='stream')renderHistory()})
switchTo('stream')
if(window.initialSidebar)setSidebar(true)
if(window.initialToolbar)setTopTools(true)
const guide=q('#guide')

q('#help').onclick=()=>guide.showModal()
guide.querySelectorAll('[data-go]').forEach(button=>{
 button.onclick=()=>{
   guide.close()
   const target=button.dataset.go
   if(target==='progress'){
     setJournal(true)
     q('#log-query').focus()
   }else if(target==='tests'){
     if(mode!=='stream')switchTo('stream')
     openResults()
   }else{
     suspend()
     if(target==='home')goHome()
     else goLive()
   }
 }
})
window.syncOverview=next=>{
 project=next;buildOverview()
 if(mode==='home'){status();layout();render()}
}
function revealFile(path,fn){
 if(changedOnly&&!fileNodes.has(path)){changedOnly=false;buildOverview()}
 const file=fileNodes.get(path)
 if(!file){q('.status').textContent='Không tìm thấy tệp trong bản đồ hiện tại.';return}
 for(let p=file;p;p=p.parent)if(p.children){p.open=true;openedFolders.add(p.path)}
 switchTo('home')
 if(fn){selected=fn.id;detail(fn)}else fileDetail(file)
 center(fn||file)
}
window.findFile=(path,name,owner)=>revealFile(path,name&&functionsByFile.get(path)?.find(n=>name===n.row[1]&&(owner===undefined||n.row[4]===owner)))
function trackingUI(){
 q('.tracking').classList.toggle('paused',!tracking)
 q('#pause-flow').textContent=tracking?'Tạm dừng theo dõi':'Tiếp tục theo dõi'
 if(!tracking&&mode==='stream'){
  q('#run-state').textContent=frozen?'Tạm dừng theo dõi':'Xem thủ công'
  q('#run-state').hidden=false
 }
 q('#track').textContent=tracking?'Dừng tự chuyển':'Theo dõi tiếp'
 if(mode==='stream'){q('.tracking span').textContent=tracking?'Tự chuyển đến bước mới':'Đang xem thủ công';return}
 q('.tracking span').textContent=(tracking?'Tự chuyển đến hàm vừa sửa':'Đang xem thủ công')+
 (latest?' · Khớp '+(latest.agent||'Codex')+' · '+latest.action+' '+[latest.owner,latest.name].filter(Boolean).join('.')+'() · '+latest.file:' · Chờ bản sửa hàm')
}
function reveal(){
 if(mode==='stream'){if(tracking){pinned=null;drawTrace();followTrace(true)}return}
 if(!latest||!tracking)return
 const n=leaves.find(n=>match(n,latest))
 if(!n)return
 if(!branch.includes(latest))branch=[latest]
 for(const leaf of leaves){
   if(branch.some(c=>match(leaf,c))){
     for(let p=leaf.parent;p;p=p.parent)p.open=true
   }
 }
 shown=latest
 historyEdit=null
 openCallGraph(n)
}
function suspend(){tracking=false;trackingUI()}
q('#track').onclick=()=>{if(frozen){frozen=false;signature='';if(held)window.syncTrace(held)}tracking=!tracking;if(tracking){businessStep=null;if(archived)restoreLive();selectedRun=null;root.querySelectorAll('.picked').forEach(el=>el.classList.remove('picked'))}trackingUI();if(tracking){reveal()}}
trackingUI()
window.syncMap=(next,changes,events=[])=>{
 recentChanges=changes
 recentEvents=events
 const testPanel=panel.querySelector('.edit-tests')
 if(testPanel&&mode!=='stream'){
   const edit=historyEdit||changes.find(c=>leaves.some(n=>n.path===inspected&&match(n,c)))
   if(edit)showTests(testPanel,edit)
 }
 if(next){
   const anchor=all.find(n=>n.path&&Math.abs(x+(n.x+108)*z-f.clientWidth/2)<150&&Math.abs(y+(n.y+32)*z-210)<90)
   rebuild(next);buildOverview()
   if(mode==='callgraph'&&!leaves.some(n=>n.path===flowPath))mode='home'
   if(!panel.hidden&&mode!=='stream'){
     const node=leaves.find(n=>n.path===inspected)
     if(node){selected=node.id;detail(node,explanationOpen)}else if(inspected?.startsWith('file:')&&fileNodes.has(inspected.slice(5)))fileDetail(fileNodes.get(inspected.slice(5)));else panel.hidden=true
   }
   if(!q('.drawer').hidden)input.oninput()
   if(mode!=='stream')status()
   layout()
   const replacement=anchor&&all.find(n=>n.path===anchor.path)
   if(replacement){x+=(anchor.x-replacement.x)*z;y+=(anchor.y-replacement.y)*z}
   render()
 }
 const matches=changes.filter((c,i)=>(c.agent||c.codex)&&!c.ambiguous&&c.action!=='Xóa'&&
   !changes.slice(0,i).some(v=>v.file===c.file&&v.owner===c.owner&&v.name===c.name)&&
   leaves.some(n=>match(n,c)))
 const last=matches[0]
 if(last&&(!latest||last.time>latest.time)){
   latest=last
   if(tracking)branch=matches.filter(c=>Math.abs(c.time-last.time)<0.5)
   trackingUI();reveal()
 }
}
}
const badge=document.querySelector('.tag'),feed=document.querySelector('#feed')
badge.onclick=()=>document.querySelector('#agents').showModal()
let version='',previous='',projectKey='',overviewKey='',selecting=false,reloading=false
let journalState={events:[],changes:[]}
const expandedRuns=new Set()
const runSearch=document.querySelector('#run-search'), runList=document.querySelector('#run-list')
function testsAfter(edit,changes,events){
 if(edit.ambiguous)return []
 if(edit.review)return events.filter(e=>e.test&&edit.review.key===e.review?.key)
 const actor=c=>c.agent||(c.codex?'Codex':'')
 const next=Math.min(edit.time+600,...changes.filter(c=>actor(c)===actor(edit)&&c.time>edit.time).map(c=>c.time))
 return events.filter(e=>e.test&&actor(e)===actor(edit)&&!!edit.task&&edit.task===e.task&&edit.run===e.run&&Date.parse(e.time)/1000>=edit.time&&Date.parse(e.time)/1000<next)
}
function testStatus(tests){
 if(tests.some(event=>event.failed||Number.isInteger(event.exit)&&event.exit!==0))return ['Lệnh có lỗi','failed']
 if(tests.some(event=>event.review?.stale))return ['Có sửa sau kiểm thử','pending']
 if(tests.length&&tests.every(event=>event.exit===0))return ['Lệnh trả mã 0','passed']
 if(tests.some(event=>event.state==='Đã gọi'))return ['Đang chạy test','pending']
 if(tests.length)return ['Chưa rõ kết quả test','pending']
 return ['Chưa ghi nhận test','']
}
function editTitle(edit){
 if(edit.review)return 'Đã lưu · '+edit.file.split('/').at(-1)
 const name=[edit.owner,edit.name].filter(Boolean).join('.')+'()'
 if(edit.action==='Thêm'||edit.action==='Xóa')return edit.action+' hàm · '+name
 const changes=(edit.diff||'').split('\n').slice(2)
 const added=changes.filter(line=>line.startsWith('+')).map(line=>line.slice(1).trim())
 const removed=changes.filter(line=>line.startsWith('-')).map(line=>line.slice(1).trim())
 const addedCall=pattern=>added.some(line=>pattern.test(line))&&!removed.some(line=>pattern.test(line))
 const labels=[
   [/\.strip\s*\(/,'Bỏ khoảng trắng đầu và cuối'],
   [/^\s*(if|elif|case|match)\b/,'Đổi điều kiện xử lý'],
   [/^\s*(raise|except)\b/,'Đổi cách xử lý lỗi'],
 ]
 for(const [pattern,label] of labels){
   if(addedCall(pattern))return label+' · '+name
 }
 if([...added,...removed].some(line=>/^return\b/.test(line)))return 'Đổi giá trị trả về · '+name
 if([...added,...removed].some(line=>/^(async\s+)?def\b/.test(line)))return 'Đổi khai báo hàm · '+name
 return 'Sửa thân hàm · '+name
}
function renderRuns(){
 const {changes,events}=journalState
 const query=runSearch.value.trim().toLowerCase()
 const list=document.createDocumentFragment()
 const grouped=new Map()
 for(const edit of [...changes].sort((a,b)=>b.time-a.time)){
   const agent=edit.ambiguous?null:edit.agent||(edit.codex?'Codex':null)
   const key=JSON.stringify(agent&&edit.task?[agent,edit.task]:[edit.time,edit.file,edit.owner,edit.name])
   const run=grouped.get(key)
   if(run)run.edits.push(edit)
   else grouped.set(key,{key,edit,edits:[edit]})
 }
 const visible=[...grouped.values()].filter(({edit,edits})=>{
   const source=edit.ambiguous?'Nhiều nguồn':edit.agent||(edit.codex?'Codex':'Chưa rõ nguồn')
   return [source,...edits.flatMap(item=>[item.name,item.file])].some(value=>value?.toLowerCase().includes(query))
 })
 for(const {key,edit,edits} of visible){
   const count=edits.length
   const button=document.createElement('button')
   const title=document.createElement('strong')
   const functions=new Set(edits.map(item=>JSON.stringify([item.file,item.owner,item.name])))
   title.textContent=edit.review?count+' tệp đã lưu':functions.size>1?'Sửa '+functions.size+' hàm · '+edit.name+'()':editTitle(edit)
   title.title=title.textContent
   const source=document.createElement('small')
   source.textContent=edit.review?edit.agent+' · Lượt '+edit.task.slice(-8):(edit.ambiguous?'Nhiều nguồn':edit.agent||(edit.codex?'Codex':'Chưa rõ nguồn'))+' · '+new Date(edit.time*1000).toLocaleTimeString('vi-VN')+(count>1?' · '+count+' lần sửa':'')
   const tests=testsAfter(edit,changes,events)
   const status=document.createElement('small')
   status.className='run-status'
   const [label, tone]=testStatus(tests)
   status.textContent=label
   if(tone)status.classList.add(tone)
   button.append(title,source,status)
   button.setAttribute('aria-expanded',String(expandedRuns.has(key)))
   button.onclick=()=>{
     if(expandedRuns.has(key))expandedRuns.delete(key)
     else expandedRuns.add(key)
     renderRuns()
   }
   list.append(button)
   if(expandedRuns.has(key)){
     const revisions=document.createElement('div')
     revisions.className='run-revisions'
     for(const revision of edits){
       const link=document.createElement('button')
       link.textContent='↳ '+editTitle(revision)
       link.onclick=()=>window.openTimelineEdit(revision)
       revisions.append(link)
     }
     list.append(revisions)
   }
 }
 if(!visible.length){
   const p=document.createElement('p');p.className=query?'run-empty':'run-empty blank';p.textContent=query?'Không có mốc phù hợp.':'Chưa có lần sửa.';list.append(p)
 }
 runList.replaceChildren(list)
}
runSearch.oninput=renderRuns
renderRuns()
document.querySelector('#log-query').oninput=()=>renderJournal()
function renderJournal(){
 const {changes,events}=journalState
 const activity=document.querySelector('#current-activity')
 const latest=events.find(event=>event.test||['Yêu cầu sửa tệp','Đọc tệp','Tìm trong mã','Chạy kiểm thử'].includes(event.label))
 activity.textContent=latest?(latest.state==='Đã gọi'?'◌ ':latest.exit===0?'✓ ':Number.isInteger(latest.exit)?'× ':'• ')+(latest.test?'Kiểm thử':latest.label)+
   (Number.isInteger(latest.exit)?' · Mã thoát '+latest.exit:' · '+latest.state):'Chờ hoạt động'
 const query=document.querySelector('#log-query').value.trim().toLowerCase()
 const visible=changes.filter(edit=>!query||[...Object.values(edit),...window.journalCopy(edit)].join(' ').toLowerCase().includes(query))
 const scroll=feed.scrollTop
 const fragment=document.createDocumentFragment()
 for(const edit of visible.sort((a,b)=>b.time-a.time)){
   const row=document.createElement('button')
   row.type='button'
   row.className='edit-row'
   const name=document.createElement('strong')
   name.textContent=editTitle(edit)
   name.title=name.textContent
   const source=document.createElement('small')
   const agent=edit.ambiguous?'Nhiều nguồn cùng khớp':edit.agent||(edit.codex?'Codex':'Chưa rõ nguồn')
   source.textContent=agent+' · '+edit.file
   const summary=document.createElement('span')
   summary.className='edit-summary'
   summary.append(name,source)
   const [label,tone]=testStatus(testsAfter(edit,changes,events))
   const status=document.createElement('span')
   status.className='test-badge '+tone
   status.textContent=label
   const stamp=document.createElement('time')
   stamp.className='journal-time'
   stamp.textContent=edit.review?'#'+edit.task.slice(-6):new Date(edit.time*1000).toLocaleTimeString('vi-VN')
   row.append(stamp,summary,status)
   row.onclick=()=>window.explainLog(edit)
   fragment.append(row)
 }
 if(!visible.length){
   const empty=document.createElement('p')
   empty.className='journal-empty'
   empty.textContent=query?'Không có lần sửa khớp.':'Khi một hàm thay đổi, chọn lần sửa tại đây để so sánh mã trước và sau.'
   fragment.append(empty)
 }
 feed.replaceChildren(fragment)
 feed.scrollTop=scroll
}
const picker=document.querySelector('#repo')
const repoStatus=document.querySelector('#repo-status')
function reportProjectStatus(message){
 for(const status of [repoStatus,document.querySelector('#chat-project-status')]){
   status.textContent=message
   status.hidden=!message
 }
}
function projectOptions(options){
 const entries=Object.entries(options).map(([id,path])=>[id,path.split(/[\\/]/)])
 return entries.map(([id,parts])=>{
   const name=parts.at(-1)
   const suffix=(segments,length)=>segments.slice(-length).join('/').toLowerCase()
   let length=1
   while(length<parts.length&&entries.some(([other,segments])=>other!==id&&suffix(segments,length)===suffix(parts,length)))length++
   const option=new Option(length>1?parts.slice(-length,-1).join('/')+' · '+name:name,id)
   option.title=options[id]
   return option
 })
}
// Both controls keep their existing change handlers and project/session handoff.
const projectMenu=document.createElement('div')
projectMenu.id='project-menu'
projectMenu.setAttribute('popover','auto')
projectMenu.setAttribute('role','dialog')
projectMenu.setAttribute('aria-label','Chọn dự án')
projectMenu.innerHTML='<div class="pm-search"><input type="search" placeholder="Tìm tên hoặc đường dẫn…" aria-label="Tìm dự án"></div><div class="pm-list"></div><div class="pm-note" role="status"></div><div class="pm-foot"></div>'
document.body.append(projectMenu)
const projectSearch=projectMenu.querySelector('input')
const projectList=projectMenu.querySelector('.pm-list')
const projectNote=projectMenu.querySelector('.pm-note')
const projectFoot=projectMenu.querySelector('.pm-foot')
let projectAnchor,showRemoved=false,showTrees=false,savingList=false
function menuButton(label,cls,action){
 const b=document.createElement('button')
 b.type='button'
 b.className=cls
 b.textContent=label
 b.onclick=action
 return b
}
function positionProjects(){
 const r=projectAnchor.getBoundingClientRect()
 const above=r.bottom>innerHeight*.55
 const available=above?r.top:innerHeight-r.bottom
 Object.assign(projectMenu.style,{left:Math.max(8,Math.min(r.left,innerWidth-projectMenu.offsetWidth-8))+'px',
   top:above?'auto':r.bottom+6+'px',bottom:above?innerHeight-r.top+6+'px':'auto',
   maxHeight:Math.min(490,available-14)+'px'})
}
function paintProjects(){
 const select=projectAnchor.previousElementSibling
 const ws=currentPickerProject
 if(!ws)return
 const removed=new Set(ws.hiddenProjects)
 const query=projectSearch.value.trim().toLowerCase()
 const entries=Object.entries(ws.options)
 const hiddenCount=entries.filter(([id])=>removed.has(id)).length
 const treeCount=entries.filter(([id])=>ws.worktrees?.[id]&&!removed.has(id)&&id!==ws.key).length
 if(!hiddenCount)showRemoved=false
 projectList.replaceChildren()
 projectFoot.replaceChildren()
 function pick(id){
   if(select.disabled||selecting||reloading||savingList)return
   projectMenu.hidePopover()
   select.value=id
   if(select.value===id)select.dispatchEvent(new Event('change'))
 }
 if(!showRemoved&&!query&&select===picker){
   const auto=menuButton('Tự động theo dõi','pm-auto',()=>pick('auto'))
   auto.setAttribute('aria-pressed',String(ws.auto))
   projectList.append(auto)
 }
 let count=0
 for(const [id,path] of entries.sort(([a],[b])=>Number(b===ws.key)-Number(a===ws.key))){
   const active=id===ws.key
   const tree=ws.worktrees?.[id]
   if(removed.has(id)!==showRemoved||!path.toLowerCase().includes(query))continue
   if(tree&&!active&&!showTrees&&!query&&!showRemoved)continue
   const name=path.split(/[\\/]/).filter(Boolean).at(-1)||path
   const row=document.createElement('div')
   row.className='pm-row'
   const title=document.createElement('strong')
   title.textContent=name
   const detail=document.createElement('small')
   detail.textContent=(tree?'Worktree · ':'')+path
   const choose=menuButton('','pm-open',()=>pick(id))
   choose.title=path
   choose.append(title,detail)
   row.append(choose)
   if(active&&!showRemoved){
     row.classList.add('pm-current')
     choose.setAttribute('aria-current','true')
     const check=document.createElement('span')
     check.textContent='✓'
     check.title='Đang mở · Chuyển dự án trước khi gỡ'
     row.append(check)
   }else{
     const restore=showRemoved
     const change=async()=>{
       if(savingList||selecting||reloading)return
       savingList=true
       try{
         const result=await window.pywebview.api.set_project_hidden(ws.key,id,!restore)
         if(selecting||reloading||currentPickerProject?.key!==ws.key)return
         if(result?.error){projectNote.textContent=result.error;return}
         currentPickerProject={...currentPickerProject,hiddenProjects:result.hiddenProjects}
         projectNote.textContent=(restore?'Đã khôi phục ':'Đã gỡ ')+name+(restore?'':'. Tệp và lịch sử vẫn được giữ.')
         paintProjects()
       }catch{projectNote.textContent='Không lưu được danh sách dự án.'}
       finally{savingList=false}
     }
     const action=menuButton(restore?'Khôi phục':'×','pm-action',change)
     action.title=(restore?'Khôi phục ':'Gỡ khỏi danh sách · ')+name
     action.setAttribute('aria-label',action.title)
     if(restore)choose.onclick=change
     row.append(action)
   }
   projectList.append(row)
   count++
 }
 if(!count){
   const empty=document.createElement('p')
   empty.textContent='Không tìm thấy dự án.'
   projectList.append(empty)
 }
 if(!showRemoved&&treeCount&&!query)projectList.append(menuButton(showTrees?'Thu gọn worktree':'Hiện worktree ('+treeCount+')','pm-trees',()=>{showTrees=!showTrees;paintProjects()}))
 if(hiddenCount)projectFoot.append(menuButton(showRemoved?'← Danh sách':'Đã gỡ ('+hiddenCount+')','pm-removed',()=>{
   showRemoved=!showRemoved;projectSearch.value='';projectNote.textContent='';paintProjects();projectSearch.focus()
 }))
 projectFoot.append(menuButton('＋ Mở thư mục…','pm-folder',()=>pick('@folder')))
 positionProjects()
}
projectSearch.oninput=()=>{projectList.scrollTop=0;paintProjects()}
projectMenu.onkeydown=e=>{
 if(e.key==='Escape'){projectMenu.hidePopover();projectAnchor.focus();e.preventDefault()}
 if(e.key==='Enter'&&e.target===projectSearch){e.preventDefault();if(!showRemoved)projectList.querySelector('.pm-open')?.click()}
 if(['ArrowDown','ArrowUp'].includes(e.key)){
   const buttons=[projectSearch,...projectList.querySelectorAll('.pm-open,.pm-auto,.pm-trees')]
   const index=buttons.indexOf(e.target)
   if(index>=0){e.preventDefault();buttons[(index+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length].focus()}
 }
 e.stopPropagation()
}
projectMenu.addEventListener('beforetoggle',e=>{
 if(e.newState==='closed')projectAnchor?.setAttribute('aria-expanded','false')
})
window.addEventListener('resize',()=>{if(projectMenu.matches(':popover-open'))positionProjects()})
function syncProjectButton(select,workspace,value){
 if(!window.codeBranchDesktop||!projectMenu.showPopover)return
 let button=document.getElementById(select.id+'-trigger')
 if(!button){
   select.hidden=true
   select.style.setProperty('display','none','important')
   button=menuButton('','project-trigger',()=>{
     if(select.disabled||selecting||reloading||savingList)return
     projectAnchor=button
     showRemoved=showTrees=false
     projectSearch.value=projectNote.textContent=''
     projectMenu.showPopover()
     button.setAttribute('aria-expanded','true')
     paintProjects()
     projectList.scrollTop=0
     projectSearch.focus()
   })
   button.id=select.id+'-trigger'
   button.setAttribute('aria-controls','project-menu')
   button.setAttribute('aria-haspopup','dialog')
   button.setAttribute('aria-expanded','false')
   select.after(button)
 }
 const path=workspace.options[workspace.key]||workspace.root||''
 button.textContent=value==='auto'?'Tự động theo dõi':path.split(/[\\/]/).filter(Boolean).at(-1)||path
 button.title=path
 if(projectAnchor===button&&projectMenu.matches(':popover-open'))paintProjects()
}
function fillProjectPicker(select,workspace,value,auto=false){
 const worktrees=workspace.worktrees||{}
 const options=projectOptions(workspace.options)
 const main=options.filter(option=>!worktrees[option.value]||option.value===value)
 const linked=options.filter(option=>worktrees[option.value]&&option.value!==value)
 const custom=window.codeBranchDesktop&&!!projectMenu.showPopover
 const expanded=custom||select.dataset.worktrees==='true'
 select.replaceChildren(...(auto?[new Option('Tự động theo dõi','auto')]:[]),...main)
 if(linked.length){
   if(expanded){
     const group=document.createElement('optgroup')
     group.label='Worktree'
     group.append(...linked)
     select.append(group)
   }
   select.add(new Option(expanded?'Thu gọn worktree':'Hiện worktree ('+linked.length+')','@worktrees'))
 }
 if(window.codeBranchDesktop)select.add(new Option('Mở thư mục…','@folder'))
 select.value=value
 select.title=workspace.root||workspace.options[value]||''
 syncProjectButton(select,workspace,value)
}
function toggleWorktreePicker(select,workspace,value,auto=false){
 if(select.value!=='@worktrees')return false
 select.dataset.worktrees=String(select.dataset.worktrees!=='true')
 fillProjectPicker(select,workspace,value,auto)
 return true
}
picker.onchange=()=>{
 const workspace=currentPickerProject
 const current=workspace?.auto?'auto':workspace?.key
 if(workspace&&toggleWorktreePicker(picker,workspace,current,true))return
 const key=picker.value
 picker.value=current
 if(key==='@folder'){chooseProjectFolder(picker,current);return}
 selectWorkspace(key)
}
let currentPickerProject
async function chooseProjectFolder(select,current){
 select.value=current
 select.disabled=true
 try{
   const result=await window.pywebview.api.choose_project_folder()
   if(result?.error){badge.textContent=result.error;return}
   if(result?.key)await selectWorkspace(result.key)
 }catch{badge.textContent='Không mở được bộ chọn thư mục.'}
 finally{select.disabled=false}
}
async function selectWorkspace(key){
 if(selecting)return false
 window.closePromptReview?.()
 selecting=true;picker.disabled=true
 const name=Array.from(picker.options).find(option=>option.value===key)?.textContent
 reportProjectStatus(name?'Đang chuyển sang '+name+'…':'Đang đọc dự án được chọn…')
 try{
  if(window.saveChatCheckpoint)await window.saveChatCheckpoint()
  const ok=window.codeBranchDesktop?await window.pywebview.api.select_project(key):
    (await fetch('/api/select/'+key,{method:'POST'})).ok
  if(!ok)throw Error('Không chọn được dự án')
  badge.textContent='Đang đổi dự án…'
  const deadline=Date.now()+60000
  do{
   const active=await get('/api/project-selection')
   if(key==='auto'?active.auto:active.key===key&&!active.auto){
    await reloadApp()
    return true
   }
   await new Promise(resolve=>setTimeout(resolve,180))
  }while(Date.now()<deadline)
  throw Error('Dự án chưa sẵn sàng. Hãy thử lại.')
 }catch(error){reportProjectStatus(error.message);selecting=false;picker.disabled=false;return false}
}
async function reloadApp(){
 if(reloading)return
 if(window.codeBranchDesktop){
   reloading=true
   try{
     await window.pywebview.api.reload_window(window.captureChatState?.()||null)
   }catch(error){
     reloading=false
     throw error
   }
 }
 else location.reload()
}
async function get(path){
 if(window.codeBranchDesktop){
  const [status,data]=await window.pywebview.api.read(path)
  if(status!==200)throw Error(status)
  return data
 }
 const response=await fetch(path);if(!response.ok)throw Error(response.status);return response.json()
}
window.readLinkedRun=(project,id)=>get('/api/history/'+project+'/'+id)
function showWriteRisks(risks){
 const box=document.querySelector('#write-risks')
 const key=JSON.stringify(risks)
 if(box.dataset.key===key)return
 box.dataset.key=key
 box.hidden=!risks.length
 box.open=false
 if(!risks.length)return
 const first=risks[0]
 box.querySelector('summary').textContent='Nguy cơ ghi đè · '+(first.functions[0]?first.functions[0]+'() · ':'')+first.path.split('/').at(-1)+(risks.length>1?' và '+(risks.length-1)+' cặp khác':'')
 const body=box.querySelector('div')
 body.textContent='Các phiên có thao tác sửa trong 90 giây qua. Kiểm tra diff trước khi tiếp tục. Chưa khẳng định đã ghi đè.'
 for(const risk of risks){
   const p=document.createElement('p')
   p.textContent=risk.agents.join(' và ')+' · '+risk.path+' · '+(risk.functions.length?'Dòng khớp trong '+risk.functions.join(', '):'Cùng tệp, chưa xác định trùng hàm')
   body.append(p)
 }
}
async function refresh(){
 try{
 if(selecting)return
 const state=await get('/api/activity')
 if(selecting)return
 if(projectKey&&state.project!==projectKey){await reloadApp();return}
 const project=await get('/api/project')
 if(selecting||project.key!==state.project)return
 projectKey=project.key
 showWriteRisks(state.risks||[])
 const fingerprint=JSON.stringify(project)
 if(!version){
   const index=await get('/api/map')
   if(selecting||reloading||index.version!==state.version)return
   start(index,project);version=index.version;renderJournal()
 }
 const startup=document.querySelector('#startup')
 const loading=state.version==='loading-'+state.project
 startup.hidden=!loading
 if(loading){
   const recent=state.runs?.[0]
   startup.firstElementChild.textContent='Đang đọc mã · '+project.files.length+' tệp trong dự án'
   startup.lastElementChild.textContent=recent?'Lịch sử gần nhất · '+(recent.event.agent||'AI')+' · '+new Date(recent.stamp*1000).toLocaleString('vi-VN'):document.querySelector('#mind').classList.contains('chat-open')?'Bạn có thể nhắn trong lúc chờ.':'Bạn có thể mở Chat trong lúc chờ.'
 }
 if(fingerprint!==overviewKey){
 if(overviewKey)window.syncOverview(project)
 window.syncChatProjects?.(project)
 overviewKey=fingerprint
 currentPickerProject=project
 fillProjectPicker(picker,project,project.auto?'auto':project.key,true)
 }
 const stale=version!==state.version
 if(!loading&&Date.now()-state.updated*1000>15000)throw Error('stale')
 badge.textContent=state.agents.length?state.agents.length+' nguồn AI':'Chưa có phiên AI'
 const roster=document.querySelector('#agents ul')
 const labels=state.agents.length?state.agents:['Chưa tìm thấy nhật ký AI cho dự án này.']
 if(roster.dataset.key!==JSON.stringify(labels)){
   roster.dataset.key=JSON.stringify(labels)
   roster.replaceChildren(...labels.map(label=>{
     const li=document.createElement('li')
     li.textContent=label
     return li
   }))
 }
 badge.classList.toggle('connected',!!state.agents.length)
 document.querySelector('#alerts').classList.toggle('errors',state.events.some(e=>e.failed||e.exit>0))
 const next=stale?await get('/api/map'):null
 if(selecting||reloading||next&&next.version!==state.version)return
 window.syncTrace(state)
 if(window.initialRun){const id=window.initialRun;await window.replayRun(id);window.initialRun=null}
 await window.refreshRuntime()
 const display=window.runSnapshot()||window.liveActivity(state)
 window.syncMap(next,display.changes||[],display.events||[])
 if(next)version=next.version
 const key=JSON.stringify([display.events,display.changes,stale])
 if(key!==previous&&!feed.contains(document.activeElement)&&!feed.matches(':hover')){
   previous=key
   journalState=display
   renderJournal()
   if(!runList.contains(document.activeElement)&&!runList.matches(':hover'))renderRuns()
 }
 }catch(err){if(!version&&err.message==='503'){badge.textContent='Đang lập chỉ mục…';return}badge.textContent='Đang kết nối lại';badge.classList.remove('connected');console.error(err)}
 finally{setTimeout(refresh,!version?180:version.startsWith('loading-')?750:2000)}
}
if(window.codeBranchDesktop)window.addEventListener('pywebviewready',()=>{
 const fonts=document.createElement('style')
 window.pywebview.api.font_styles().then(css=>{fonts.textContent=css;document.head.append(fonts)}).catch(()=>{})
 refresh()
},{once:true})
else refresh()
