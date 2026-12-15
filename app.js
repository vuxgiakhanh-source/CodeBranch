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
 q('#working').textContent=project.files.length+' tệp'+(project.changed===null?' trong bản đồ':' · '+added+' tệp mới chưa theo dõi')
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
 q('#count').textContent=rows.length+' hàm và phương thức'+(index.errors.length?' · '+index.errors.length+' tệp lỗi':'')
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
let layer=0,layerFocus=null,originEvent=null,selectionPath=null
const {observationKey,syncObservation,taskItems,evidence,matchingCalls}=window.observations
const runPicker=q('#trace-runs'),groupPicker=q('#call-group'),detailZoom=q('#detail-zoom')
const ratios=[1,1,1,1]
const [zoomOut,zoomReset,zoomIn]=detailZoom.querySelectorAll('button')
const zoomSlider=q('#detail-zoom-slider')
function setDetailZoom(value){
 const previous=ratios[layer]
 const scrollHost=layerHost.querySelector('.bm-canvas')||layerHost
 const scrollTop=scrollHost.scrollTop
 const next=Math.max(.5,Math.min(2.5,Math.round(value*100)/100))
 ratios[layer]=next
 layerHost.style.setProperty('--detail-scale',next)
 const percent=Math.round(next*100)
 zoomReset.textContent=percent+'%'
 zoomSlider.value=percent
 zoomSlider.setAttribute('aria-valuetext',percent+'%')
 zoomOut.disabled=next<=.5
 zoomIn.disabled=next>=2.5
 if(previous!==next){scrollHost.scrollTop=scrollTop*next/previous;if(layer===2)displayLayer()}
}
zoomOut.onclick=()=>setDetailZoom(ratios[layer]-.1)
zoomReset.onclick=()=>setDetailZoom(1)
zoomIn.onclick=()=>setDetailZoom(ratios[layer]+.1)
zoomSlider.oninput=()=>setDetailZoom(zoomSlider.valueAsNumber/100)
layerHost.addEventListener('wheel',e=>{
 if(detailZoom.hidden||!e.deltaY||(!e.ctrlKey&&layer!==2))return
 e.preventDefault()
 setDetailZoom(ratios[layer]*Math.exp(-e.deltaY*.0015))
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
 bar.hidden=mode!=='stream'||!current
 if(bar.hidden)return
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
 q('#resume-live').hidden=live||!!archived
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
q('#resume-live').onclick=()=>{if(!tracking)q('#track').click()}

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
 if(layerFocus!==event)q('#trace-match').replaceChildren()
 layerFocus=event
 if(!q('#codex-chat').hidden)q('#chat-close').click()
 displayLayer()
}
function displayLayer(){
 const enabled=mode==='stream'
 root.classList.toggle('replay',!!archived)
 const runtime=!!all[0]?.event?.runtime
 const items=all[0]?.items||[]
 if(enabled){
   updateContext(items)
   const traceSummary=q('#trace-summary')
   traceSummary.title=traceSummary.textContent
 }
 else q('#trace-context').hidden=true
 layerBar.hidden=!enabled
 q('#run-screen-actions').hidden=!enabled
 q('#pause-flow').hidden=!!archived
 q('#stop-flow').hidden=!!archived
 layerHost.hidden=!enabled||layer===1
 detailZoom.hidden=layerHost.hidden||layer===0&&runtime
 if(!detailZoom.hidden)setDetailZoom(ratios[layer])
 world.inert=!layerHost.hidden
 q('.zoom').inert=!layerHost.hidden
 q('#fit').title=enabled&&runtime?'Về 100% tại lời gọi được chọn':'Căn lại toàn bộ sơ đồ'
 layerButtons.forEach((button,i)=>button.setAttribute('aria-pressed',String(i===layer)))
 technicalLabel.firstChild.nodeValue=layer===0?'Xem sâu ':layerButtons[layer].textContent.trim()+' '
 if(!enabled)technicalMenu.open=false
 dock.hidden=!enabled||!runtime||layer!==0||root.classList.contains('inspector-open')
 root.classList.toggle('with-dock',!dock.hidden)
 if(!dock.hidden)showDockTab(q('#codex-chat').hidden?(dockTab===1?0:dockTab):1)
 const focus=selectionPath&&layerFocus?{...layerFocus,file:selectionPath}:layerFocus
 paintOverview(layerHost.hidden?null:{items,layer,index,projectId:project.key,prefix:project.prefix,focus,go:chooseLayer,onSelect:selectStep,zoom:ratios[layer],archived:!!archived})
}
function chooseLayer(next,event){
 layer=next
 if(event){
   if(layerFocus!==event)q('#trace-match').replaceChildren()
   if(!archived)suspend()
   if(event.staticOnly&&!layerFocus?.staticOnly)originEvent=layerFocus
   if(!event.staticOnly)originEvent=null
   if(event!==layerFocus)selectionPath=null
   layerFocus=event
 }
 if(next<2&&layerFocus?.staticOnly){layerFocus=originEvent;originEvent=null}

 const detail=layerFocus&&!layerFocus.staticOnly&&all[0]?.items?.includes(layerFocus)
 setInspector(!!detail&&(next===1||next===3))
 displayLayer()
 layerHost.scrollTop=0
 if(next===1){
   folds.clear()
   if(layerFocus?.agent)folds.set(layerFocus.agent,false)
   canvas.reset();drawTrace();fit()
   const target=all.find(n=>n.event===layerFocus)
   if(target&&target.y*z+y>f.clientHeight-90)focusTrace(target)
 }
 if(detail&&(next===1||next===3)){
   const node={event:layerFocus,routeFile:selectionPath}
   if(tracking&&!archived)explainStep(node,true)
   else traceDetail(node,false)
 }
}
const layerButtons=[...layerBar.querySelectorAll('button')]
const technicalMenu=q('#technical-layers'),technicalLabel=technicalMenu.querySelector('summary')
layerButtons.forEach((button,i)=>button.onclick=()=>{
 const restoreFocus=i>0&&technicalMenu.open&&technicalMenu.contains(document.activeElement)
 technicalMenu.open=false
 chooseLayer(i)
 if(restoreFocus)technicalLabel.focus()
})
document.addEventListener('pointerdown',event=>{
 if(technicalMenu.open&&!technicalMenu.contains(event.target))technicalMenu.open=false
})
technicalMenu.addEventListener('keydown',event=>{
 if(event.key==='Escape'&&technicalMenu.open){
   event.preventDefault()
   technicalMenu.open=false
   technicalLabel.focus()
 }
})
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
 alternate.replaceChildren()
 const items=all[0]?.items||[]
 const visible=items.filter(e=>view==='tests'?e.test||Number.isInteger(e.exit)||e.failed:view==='files'?e.file:true)
 if(view==='timeline')visible.sort((a,b)=>a.runtime?a.order-b.order:studioTime(a)-studioTime(b))
 for(const e of visible){
   const info=window.explainActivity(e)
   const button=document.createElement('button')
   button.className='milestone '+info.tone
   button.textContent=view==='files'?e.file+' · '+(e.fn||info.heading):
     info.time+' · '+info.actor+' · '+info.heading+' · '+info.status+(view==='logs'&&info.text?' · '+info.text:'')
   button.onclick=()=>chooseLayer(view==='files'?3:1,e)
   alternate.append(button)
 }
 if(!visible.length)alternate.textContent='Chưa có dữ liệu cho mục này.'
}
function runControls(e,items,info){
 const group=e?.task?taskItems(items,e):items
 const start=e?.started?{time:e.started}:group.find(a=>a.lifecycle==='task_started'&&a.agent===e?.agent)
 const end=group.find(a=>a.agent===e?.agent&&(a.lifecycle==='task_complete'||a.lifecycle==='turn_aborted'))
 const elapsed=start?Math.max(0,Math.floor((studioTime(end)||Date.now())/1000-studioTime(start)/1000)):null
 const state=q('#run-state')
 state.textContent=frozen?'Đã dừng':!tracking?'Đang xem lại':end?'Đã kết thúc':info.tone==='error'?'Có lỗi':start&&Date.now()-studioTime(group[0])<120000?'Đang chạy':'Gần nhất'
 state.className=end||!tracking||frozen?'muted':info.tone
 state.dataset.live=String(state.textContent==='Đang chạy')
 q('#run-clock').textContent=elapsed!==null&&elapsed<86400?new Date(elapsed*1000).toISOString().slice(11,19):info.time||'—'
 const main=archived?.events.find(a=>a.document)||archived?.changes[0]||e
 q('#view-title').textContent=main?window.runTitle(main):project.root.split(/[\\/]/).at(-1)
 q('#view-title').title=q('#view-title').textContent
 if(e?.runtime){
   const complete=items.some(a=>a.finished)
   state.textContent=complete?'Đã ghi':'Đang theo dõi'
   q('#run-clock').textContent=info.time
   q('.status').textContent=info.actor+' · '+items.length+' lời gọi · '+new Set(items.map(a=>a.file)).size+' tệp'
   return
 }
 const outside=archived?.events.filter(a=>a.outside).length||0
 q('.status').textContent=archived?info.actor+' · '+(archived.events.length-outside)+' mốc trong dự án'+(outside?' · '+outside+' mốc ngoài dự án':''):info.actor+' · '+group.filter(a=>!a.lifecycle).length+' hoạt động trong lượt'
 q('.status').title=info.text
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
 frozen=true;suspend();q('#run-state').textContent='Đã dừng'
}
q('#settings').onclick=q('#more-flow').onclick=()=>q('#prefs').showModal()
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
function describeTab(kind){
 const items=all[0]?.items||[]
 const subset=items.filter(e=>kind==='tests'?e.test||e.failed||Number.isInteger(e.exit):kind==='files'?e.file:kind==='progress'?e.action:true)
 traceDetail({kind,items:subset,summaryTab:true})
}
window.describeJournal=kind=>{
 if(mode!=='stream')switchTo('stream')
 describeTab(kind)
}
root.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>{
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
new ResizeObserver(layoutSide).observe(workspace)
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
q('#more-runs').onclick=()=>{q('#history-list').classList.toggle('expanded');q('#more-runs').textContent=q('#history-list').classList.contains('expanded')?'Thu gọn ↑':'Xem tất cả →'}
q('#alerts').onclick=()=>{if(mode!=='stream')switchTo('stream');viewTab('tests')}
q('#filter-log').onclick=()=>{q('#filter-log').classList.toggle('on');renderJournal()}
q('#full-log').onclick=()=>root.classList.toggle('large-log')
q('#download-log').onclick=()=>{
 const link=document.createElement('a')
 link.href=URL.createObjectURL(new Blob([q('#feed').innerText],{type:'text/plain;charset=utf-8'}))
 link.download='CodeBranch-log.txt';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000)
}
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
 if(showPanel)setInspector(true)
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
 const routeItems=e?.runtime&&layer===1?window.observations.executionGroups(items).find(g=>g.calls.includes(e))?.calls||items:all[0]?.items||items
 const route=window.fileJourney(routeItems,e,!!archived)
 const activeFile=node?.routeFile||e?.file
 const selectedIndex=route.findIndex(r=>r.event===e&&r.file===activeFile)
 if(route.length&&layer!==3){
   const pathCard=add(panel,'section','','insight journey')
   const top=add(pathCard,'div','','journey-title')
   add(top,'b',e?.runtime?'Thứ tự gọi hàm':archived||e?.task?'Hành trình qua tệp':'Tệp trong phiên')
   add(top,'span',new Set(route.map(r=>r.file)).size+' tệp')
   if(e?.excerpt)add(pathCard,'small','Cùng lần sửa · Theo thứ tự trong bản vá','excerpt-note')
   const list=add(pathCard,'div','','journey-list')
   route.forEach(({event,file},i)=>{
     const active=i===selectedIndex
     const detail=window.explainActivity(event)
     const button=add(list,'button','','stop'+(active?' current':''),()=>traceDetail({event,routeFile:file}))
     button.style.setProperty('--accent',window.stepLook(event)[1])
     button.setAttribute('aria-pressed',String(active))
     window.stepIcon(add(button,'i','','step-symbol'),event)
     const copy=add(button,'div','','stop-copy')
     add(copy,'b',event.runtime?'#'+event.order+' · '+event.fn+'()':file.split('/').at(-1))
     const action=event.stage|| (event.document?'Bổ sung tài liệu':event.action?event.action+' '+event.name:event.label||event.test)
     add(copy,'small',event.runtime?file.split('/').at(-1)+(event.line?' · '+event.line:''):action+' · '+detail.actor.split(' › ').at(-1))
     add(button,'time',event.runtime?(event.elapsed!=null?event.elapsed+' ms':event.state):detail.time)
     button.title=file
     if(active)list.scrollTop=Math.max(0,button.offsetTop-55)
   })
 }
 const card=add(panel,'section','','insight step-detail')
 const bar=add(card,'div','','insight-top')
 add(bar,'b',node?.summaryTab?'Tổng quan':e?.runtime?'Lời gọi #'+e.order:selectedIndex>=0?'Chi tiết chặng '+(selectedIndex+1):'Chi tiết hoạt động')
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
   const path=(e.action?project.prefix:'')+activeFile.replace(/^\.\//,'')
   const file=add(card,'button',path.split('/').at(-1)+' ↗','file-link',()=>window.findFile(path))
   story.prepend(file)
   file.title=path
   file.disabled=!project.files.some(([p])=>p===path)
 }
 if(e?.action){
   if(e.diff)diffSummary(card,e)
   if(e.action!=='Xóa')add(card,'button','Xem luồng gọi hàm','more-info',()=>window.openTimelineEdit(e))
 }
 if(node?.folder)add(card,'button',node.open?'Thu gọn nhánh':'Mở nhánh','more-info',()=>{
    folds.set(node.name,node.open)
    anchoredTrace(Math.max(1,level),node.id)
    traceDetail(all.find(n=>n.id===node.id)||node)
 })
 if(!tracking)add(card,'button',archived?'Về trực tiếp':'Theo dõi tiếp','more-info',pauseTracking)
 if(route.length){panel.scrollTop=0;return}
 const timeline=add(panel,'section','','insight steps')
 add(timeline,'b','Tiến trình chi tiết')
 const relevant=e?.task?taskItems(items,e):items
 const important=window.keySteps(relevant)
 const history=archived&&important.length?important.slice(-5).reverse():relevant.slice(0,5)
 if(e&&!history.includes(e))history.unshift(e)
 for(const item of history.reverse()){
   const detail=window.explainActivity(item)
   const b=add(timeline,'button','','milestone '+detail.tone+(item===e?' current':''),()=>traceDetail({event:item,items}))
   b.style.setProperty('--accent',window.stepLook(item)[1])
   window.stepIcon(add(b,'i','','step-symbol'),item)
   add(b,'span',item.document?'Bổ sung tài liệu':detail.heading)
   add(b,'time',detail.time)
   b.title=detail.actor+' · '+detail.status
 }
 if(!history.length)add(timeline,'p','Chưa có bước nào.')
 panel.scrollTop=0
}
let archived=null,requestNumber=0
function restoreLive(){
 ++requestNumber
 archived=null;selectedRun=null;frozen=false;layer=0;layerFocus=null;selectionPath=originEvent=null
 q('.journal-head b').textContent='Nhật ký thực thi (Live)'
 if(held)stream=window.liveActivity(held)
 previous=''
 journalState={changes:stream.changes,events:stream.events}
 renderJournal();renderRuns()
}
async function openRun(id,button,from=null,requestedLayer=1){
 const request=++requestNumber
 try{
   const data=await get('/api/history/'+project.key+'/'+id)
   if(request!==requestNumber||data.project!==project.key)return
   q('#trace-match').replaceChildren()
   selectionPath=originEvent=null
   selectedRun=id;archived=data;frozen=false;level=1;layer=data.events[0]?.runtime?0:1;layerFocus=null
   suspend();folds.clear();canvas.reset()
   if(mode!=='stream')switchTo('stream')
   setSidebar(!!data.events[0]?.runtime&&window.innerWidth>=1180)
   setInspector(false)
   setJournal(false)
   viewTab('graph');drawTrace()
   fit()
   const items=all[0].items
   const matched=from?matchingCalls(from,items,project.prefix):[]
   const event=matched.length===1?matched[0]:items.filter(a=>a.runtime&&a.fn==='read_rows').at(-1)||items.find(a=>a.runtime&&a.crossFile)||items.find(a=>a.contract&&a.order===0)||items.find(a=>a.document)||items.find(a=>a.action)||window.keySteps(items).at(-1)||items.find(a=>!a.lifecycle)||items[0]
   traceDetail({items,event},false)
   if(from){
     chooseLayer(matched.length===1?requestedLayer:1,event)
     q('#trace-match').textContent=matched.length===1?'Khớp hàm và phiên bản tệp':matched.length?'Nhiều vị trí khớp · Chọn bên dưới':'Chỉ liên kết tác vụ · Chưa khớp hàm'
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
   q('.journal-head b').textContent='Nhật ký lượt đã lưu'
   recentChanges=data.changes;recentEvents=data.events
 }catch(err){
   button.title='Không tải được lượt đã lưu'
   q('.status').textContent='Không đọc được lượt đã lưu cho dự án này.'
 }
}
function renderHistory(){
 const list=q('#history-list'),query=q('#run-search').value.trim().toLowerCase()
 const entries=stream.runs||[]
 const frag=document.createDocumentFragment()
 for(const {id,event:e,stamp} of entries){
   const info=window.explainActivity(e)
   if(!query&&id!==selectedRun&&!list.classList.contains('expanded')&&e.lifecycle&&!e.failed&&entries.some(r=>!r.event.lifecycle))continue
   if(![id,window.runTitle(e),info.actor,info.heading,e.file].join(' ').toLowerCase().includes(query))continue
   const b=document.createElement('button')
   const title=document.createElement('b'),sub=document.createElement('small')
   const when=new Date(stamp*1000)
   title.textContent=window.runTitle(e)
   b.className=info.tone+(id===selectedRun?' chosen':'')
   sub.textContent='#'+id.slice(-6)+' · '+when.toLocaleDateString('vi-VN',{day:'2-digit',month:'2-digit'})+' '+info.time
   b.title=info.actor+' · '+info.heading+' · '+when.toLocaleString('vi-VN')
   b.append(title,sub)
   b.onclick=()=>openRun(id,b)
   frag.append(b)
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
 else if(!count)q('.status').textContent='Chưa có phiên AI cho dự án này.'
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
window.replayRun=id=>openRun(id,q('#stream'))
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
 q('#home').classList.add('on')
 detail(n);status();layout();center(all[0])
}
function status(){
 root.classList.toggle('studio',mode==='stream')
 viewTab('graph')
 root.querySelectorAll('.primary button').forEach(b=>b.classList.toggle('on',b.dataset.nav===(mode==='stream'?'stream':'home')))
 levels.hidden=mode!=='stream'
 q('#expand').title=mode==='stream'?'Căn toàn bộ luồng':'Thu gọn các nhánh'
 q('#expand').setAttribute('aria-label',q('#expand').title)
 q('#stream').classList.toggle('on',mode==='stream')
 if(mode==='stream'){
   q('#home').classList.remove('on')
   q('#view-title').textContent='Luồng hoạt động AI'
   return
 }
 if(mode==='callgraph'){
   q('#home').classList.add('on')
   q('#view-title').textContent='Luồng gọi hàm'

   const rootNode=graph()
   q('.status').textContent=rootNode.children?.length?'Bên trái gọi vào hàm giữa · Bên phải được hàm giữa gọi':'Chưa xác định được lời gọi trực tiếp trong phạm vi mã đã quét.'
   return
 }
 q('#view-title').textContent='Bản đồ dự án'
 q('#home').classList.toggle('on',mode==='home')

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
 const button=q('#toggle-inspector')
 button.title=open?'Đóng chi tiết lượt':'Mở chi tiết lượt'
 button.textContent=button.title
 button.setAttribute('aria-label',button.title)
 button.setAttribute('aria-expanded',String(open))
}
function setJournal(open){
 if(open&&activeView!=='graph')viewTab('graph')
 preserveGraphCenter(()=>{
   q('#journal').hidden=!open
   if(!open)root.classList.remove('large-log')
 })
 q('#return').setAttribute('aria-expanded',String(open))
}
q('#toggle-inspector').onclick=()=>{
 if(q('#prefs').open)q('#prefs').close()
 const open=!root.classList.contains('inspector-open')
 if(open&&panel.hidden)explainStep(pinned,true)
 setInspector(open)
}
q('#return').onclick=()=>setJournal(q('#journal').hidden)
q('#close-journal').onclick=()=>{setJournal(false);q('#return').focus()}

if(window.codeBranchDesktop){
 const toggle=q('#chat-toggle'),chat=q('#codex-chat'),messages=q('#chat-messages')
 const composer=q('#chat-composer'),input=q('#chat-text'),send=q('#chat-send'),feedback=q('#chat-status'),external=q('#chat-open-app')
 let thread=null,revision=0,timer,rendered='',history=[],blocked=true
 const outgoing=new Map(),recovery=new Map()
 const sessions=q('#chat-session'),model=q('#chat-model'),attach=q('#chat-attach'),chips=q('#chat-files')
 const latestChat=document.createElement('button')
 latestChat.type='button'
 latestChat.textContent='↓ Tin mới nhất'
 latestChat.className='chat-jump'
 latestChat.hidden=true
 composer.before(latestChat)
 const atBottom=()=>messages.scrollHeight-messages.clientHeight-messages.scrollTop<36
 messages.addEventListener('scroll',()=>{latestChat.hidden=atBottom()})
 latestChat.onclick=()=>{messages.scrollTop=messages.scrollHeight;latestChat.hidden=true}
 const drafts=new Map()
 let sendError=''
 const recover=document.createElement('button')
 recover.type='button';recover.hidden=true;recover.textContent='Khôi phục tin trước'
 feedback.after(recover)
 recover.onclick=()=>{
   const prior=recovery.get(thread)
   if(!prior)return
   if(input.value||files.length)recovery.set(thread,{text:input.value,files,model:model.value})
   else recovery.delete(thread)
   input.value=prior.text;files=prior.files;model.value=prior.model
   recover.hidden=!recovery.has(thread);drawFiles();input.focus()
 }
 input.addEventListener('input',()=>{if(sendError){sendError='';feedback.textContent=''}})
 let files=[],draftThread=null
 function drawFiles(){
   chips.replaceChildren()
   for(const file of files){
     const chip=document.createElement('button')
     chip.type='button';chip.title=file;chip.textContent=file.split(/[\\/]/).pop()+' ×'
     chip.onclick=()=>{files=files.filter(f=>f!==file);drawFiles()}
     chips.append(chip)
   }
   q('#chat-mode').textContent=files.length?'Gửi đường dẫn cục bộ, không tải tệp lên.':''
 }
 model.onchange=drawFiles
 attach.onclick=async()=>{
   const id=draftThread
   try{
     const paths=await window.pywebview.api.chat_files()
     if(id===draftThread){files=[...new Set([...files,...paths])];drawFiles()}
   }catch{feedback.textContent='Không mở được trình chọn tệp.'}
 }
 const fitDraft=()=>{input.style.height='auto';input.style.height=Math.min(input.scrollHeight+2,Math.round(innerHeight*.2))+'px'}
 input.addEventListener('input',fitDraft)
 input.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();if(!e.repeat)composer.requestSubmit()}}
 function switchDraft(id){
   if(id===draftThread)return
   if(draftThread)drafts.set(draftThread,{text:input.value,files,model:model.value})
   sendError=''
   draftThread=id
   const d=drafts.get(id)
   input.value=d?.text||'';files=d?.files||[];model.value=d?.model||'';drawFiles()
 }
 drawFiles()
 window.pywebview.api.chat_models().then(options=>{
   for(const [id,name] of Object.entries(options))model.add(new Option(name,id))
   if(!Object.keys(options).length)model.options[0].text='Model phiên · chưa tải được danh sách'
 }).catch(()=>{model.options[0].text='Chưa tải được model'})

 sessions.onchange=()=>{
   clearTimeout(timer)
   history=[];blocked=true;recover.hidden=true
   thread=sessions.value||null
   messages.replaceChildren()
   rendered=''
   send.disabled=true
   external.disabled=true
   feedback.textContent='Đang đọc cuộc trò chuyện…'
   load(++revision)
 }
 toggle.hidden=false
 function setOpen(open){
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
     thread=null;rendered='';messages.replaceChildren();send.disabled=true;external.disabled=true
     feedback.textContent='Đang đọc cuộc trò chuyện…'
     sessions.hidden=true
     const openVersion=revision
     window.pywebview.api.chat_options().then(options=>{
       if(openVersion!==revision)return
       sessions.replaceChildren(new Option('Phiên theo nhật ký dự án',''))
       for(const [id,title] of Object.entries(options))sessions.add(new Option(title+' · '+id.slice(-8),id))
       sessions.hidden=sessions.length<2
     })
     load(revision)
     input.focus()
     requestAnimationFrame(fitDraft)
   }else toggle.focus()
 }
 function renderChat(force=false){
     const pending=outgoing.get(thread)
     const conversation=pending&&!pending.seen?[...history,{role:'user',text:pending.payload,local:true}]:history
     const key=JSON.stringify(conversation)
     if(key===rendered)return
     const follow=force||!rendered||atBottom()
     const items=conversation.map(item=>{
       const article=document.createElement('article'),name=document.createElement('b'),body=document.createElement('div')
       article.className='chat-message '+item.role
       name.textContent=item.local?'Bạn · Đang gửi…':item.pending?'Bạn · Đang chờ xử lý':item.role==='user'?'Bạn':'Codex'
       body.className='chat-prose'
       if(window.messageHtml)body.innerHTML=window.messageHtml(item.text)
       else body.textContent=item.text
       if(item.local||item.pending)article.append(name)
       article.append(body)
       if(item.role==='codex'){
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
       }
       return article
     })
     let keep=0
     while(keep<items.length&&messages.children[keep]?.isEqualNode(items[keep]))keep++
     while(messages.children.length>keep)messages.lastElementChild.remove()
     messages.append(...items.slice(keep))
     if(follow)messages.scrollTop=messages.scrollHeight
     latestChat.hidden=follow||atBottom()
     rendered=key
 }
 const reconnect=q('#chat-reconnect')
 reconnect.onclick=async()=>{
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
 async function load(version,cursor=null,until=Date.now()+15000){
   let delay=1200,next=null
   try{
     const data=await window.pywebview.api.chat_history(thread,cursor)
     if(data.cursor){
       delay=40
       next=data.cursor
     }
     if(data.unchanged)return
     if(version!==revision)return
     if(data.error){
       send.disabled=true
       blocked=true;feedback.textContent=data.error
       return
     }
     thread=data.threadId
     switchDraft(thread)
     const waiting=data.pending||[]
     q('#chat-title').textContent=data.imported?'Phiên nhập từ ngoài':'Codex'
     q('#chat-title').title='Phiên '+thread.slice(-8)
     if(sessions.options?.[0]&&!sessions.value)sessions.options[0].text='Phiên dự án · '+thread.slice(-8)
     const sending=outgoing.get(thread)
     blocked=!!data.imported||waiting.length>0||data.pending===null
     external.disabled=false;send.disabled=!!sending||blocked
     recover.hidden=!recovery.has(thread)
     history=[...data.messages,...waiting]
     if(sending){
       if(data.messages.some(m=>m.role==='user'&&!sending.previous.has(m.id)&&m.text.trim()===sending.payload))sending.seen=true
       feedback.textContent=sending.seen?'Codex đã nhận tin · Đang xử lý…':'Đang gửi…'
     }
     if(!sending){
       input.disabled=data.imported
       feedback.textContent=waiting.length?'Còn '+waiting.length+' tin trong hàng đợi. Mở trong Codex để kiểm tra.':
         data.imported?'Lịch sử nhập từ bên ngoài · Chỉ xem.':data.pending===null?'Không đọc được trạng thái hàng đợi.':sendError
     }
     if(reconnect.disabled&&!feedback.textContent){
       feedback.textContent='Đã đồng bộ phiên Codex'
       setTimeout(()=>{if(feedback.textContent==='Đã đồng bộ phiên Codex')feedback.textContent=''},2200)
     }
     renderChat()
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
   if(!message||!id||id!==draftThread)return
   if(outgoing.has(id)){
     feedback.textContent='Đang xử lý tin trước. Bản nháp mới chưa gửi.'
     return
   }
   if(send.disabled||blocked)return
   const draft={text:input.value,files:[...files],model:model.value}
   const pending={previous:new Set(history.map(m=>m.id)),payload:message+(files.length?'\n\nTệp tham chiếu trên máy này:\n'+files.join('\n'):'')}
   outgoing.set(id,pending)
   drafts.delete(id)
   send.disabled=true;sendError=''
   input.value='';input.style.height='';files=[];drawFiles()
   feedback.textContent='Đang gửi…'
   renderChat(true);input.focus()
   let result
   try{
     result=await window.pywebview.api.chat_send(id,message,draft.model,draft.files)
   }catch{
     result={error:'Chưa xác nhận đã gửi. Kiểm tra trong Codex trước khi thử lại.'}
   }
   outgoing.delete(id)
   const current=id===thread&&id===draftThread
   if(!result?.completed&&!pending.seen){
     if(id===draftThread&&!input.value&&!files.length){
       input.value=draft.text;files=draft.files;model.value=draft.model;drawFiles()
     }else recovery.set(id,draft)
   }
   if(!current||chat.hidden)return
   recover.hidden=!recovery.has(id)
   send.disabled=blocked
   if(result?.completed){
     feedback.textContent='Đang đồng bộ kết quả…'
     clearTimeout(timer);load(++revision)
   }else{
     renderChat()
     feedback.textContent=sendError=result?.error||'Chưa xác nhận được kết quả.'
   }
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
    const tools=layer===1?q('.zoom'):detailZoom.hidden?q('.map-tools'):detailZoom
    tools?.querySelectorAll('button')[i]?.click()
    return
  }
  if(e.ctrlKey&&e.key.toLowerCase()==='k'){e.preventDefault();input.focus();input.select()}
  if(e.key==='Escape'){
    drawer.hidden=true
    if(mode!=='stream')panel.hidden=true
    else if(root.classList.contains('inspector-open')){setInspector(false);q('#more-flow').focus()}
    input.blur()
  }
})
document.addEventListener('pointerdown',e=>{
 if(!e.target.closest('.search,.drawer'))drawer.hidden=true
})
q('#people').onclick=()=>q('#agents').showModal()
root.querySelectorAll('[data-nav]').forEach(button=>button.onclick=()=>{
 const to=button.dataset.nav
 if(to==='people')q('#prefs').close()
 q('#'+to).click()
})
q('#run-search').addEventListener('input',()=>{if(mode==='stream')renderHistory()})
q('#home').onclick=()=>{switchTo('home')}
q('#stream').onclick=()=>{restoreLive();tracking=true;pinned=null;selectedRun=null;frozen=false;switchTo('stream');trackingUI();followTrace()}
switchTo('stream')
const guide=q('#guide')

q('#help').onclick=()=>guide.showModal()
guide.querySelectorAll('[data-go]').forEach(button=>{
 button.onclick=()=>{
   guide.close()
   const target=button.dataset.go
   if(target==='progress'||target==='tests'){
     if(q('#journal').hidden)q('#return').click()
     const tab=q('[data-journal="'+target+'"]')
     tab.click()
     tab.focus()
   }else{
     suspend()
     q('#'+target).click()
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
 if(!tracking&&mode==='stream')q('#run-state').textContent=frozen?'Đã dừng':'Đang xem lại'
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
root.addEventListener('pointerdown',e=>{if(e.target.closest('.field,.drawer,aside,.bar button:not(#return),#feed button,input'))suspend()},true)
f.addEventListener('wheel',suspend)
input.addEventListener('input',suspend)
q('#track').onclick=()=>{if(frozen){frozen=false;signature='';if(held)window.syncTrace(held)}tracking=!tracking;if(tracking){if(archived)restoreLive();selectedRun=null;root.querySelectorAll('.picked').forEach(el=>el.classList.remove('picked'))}trackingUI();if(tracking){reveal()}}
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
let version='',previous='',projectKey='',overviewKey='',selecting=false
let journalTab='progress',journalState={events:[],changes:[]}
const expandedRuns=new Set()
const runSearch=document.querySelector('#run-search'), runList=document.querySelector('#run-list')
function testsAfter(edit,changes,events){
 if(edit.ambiguous)return []
 const actor=c=>c.agent||(c.codex?'Codex':'')
 const next=Math.min(edit.time+600,...changes.filter(c=>actor(c)===actor(edit)&&c.time>edit.time).map(c=>c.time))
 return events.filter(e=>e.test&&actor(e)===actor(edit)&&!!edit.task&&edit.task===e.task&&edit.run===e.run&&Date.parse(e.time)/1000>=edit.time&&Date.parse(e.time)/1000<next)
}
function testStatus(tests){
 if(tests.some(event=>Number.isInteger(event.exit)&&event.exit!==0))return ['Test có lỗi','failed']
 if(tests.length&&tests.every(event=>event.exit===0))return ['Test đã qua','passed']
 if(tests.some(event=>event.state==='Đã gọi'))return ['Đang chạy test','pending']
 if(tests.length)return ['Chưa rõ kết quả test','pending']
 return ['Chưa ghi nhận test','']
}
function editTitle(edit){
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
   return [source,...edits.flatMap(item=>[item.name,item.file])].some(value=>value.toLowerCase().includes(query))
 })
 for(const {key,edit,edits} of visible){
   const count=edits.length
   const button=document.createElement('button')
   const title=document.createElement('strong')
   const functions=new Set(edits.map(item=>JSON.stringify([item.file,item.owner,item.name])))
   title.textContent=functions.size>1?'Sửa '+functions.size+' hàm · '+edit.name+'()':editTitle(edit)
   title.title=title.textContent
   const source=document.createElement('small')
   source.textContent=(edit.ambiguous?'Nhiều nguồn':edit.agent||(edit.codex?'Codex':'Chưa rõ nguồn'))+' · '+new Date(edit.time*1000).toLocaleTimeString('vi-VN')+(count>1?' · '+count+' lần sửa':'')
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
   const p=document.createElement('p');p.className='run-empty';p.textContent=query?'Không có mốc phù hợp.':'Chưa có lần sửa.';list.append(p)
 }
 runList.replaceChildren(list)
}
runSearch.oninput=renderRuns
renderRuns()
const journalTabs=[...document.querySelectorAll('[data-journal]')]
for(const button of journalTabs)button.onclick=event=>{
 journalTab=button.dataset.journal
 for(const item of journalTabs)item.setAttribute('aria-pressed',String(item===button))
 renderJournal()
 feed.scrollTop=0
 if(event.isTrusted)window.describeJournal(journalTab)
}
document.querySelector('#log-query').oninput=()=>renderJournal()
function renderJournal(){
 const {changes,events}=journalState
 const activity=document.querySelector('#current-activity')
 const latest=events.find(event=>event.test||['Yêu cầu sửa tệp','Đọc tệp','Tìm trong mã','Chạy kiểm thử'].includes(event.label))
 activity.textContent=latest?(latest.state==='Đã gọi'?'◌ ':latest.exit===0?'✓ ':Number.isInteger(latest.exit)?'× ':'• ')+(latest.test?'Kiểm thử':latest.label)+
   (Number.isInteger(latest.exit)?' · Mã thoát '+latest.exit:' · '+latest.state):'Chờ hoạt động'
 const timeline=[...changes.map(edit=>({time:edit.time*1000,edit})),
   ...events.map(event=>({time:Date.parse(event.time),event}))]
 const query=document.querySelector('#log-query').value.trim().toLowerCase()
 const visible=timeline.filter(({event})=>!document.querySelector('#filter-log').classList.contains('on')||event?.failed||event?.exit>0).filter(({edit,event})=>!query||[...Object.values(edit||event),...window.journalCopy(edit||event)].join(' ').toLowerCase().includes(query)).filter(({edit,event})=>journalTab==='logs'||
   (journalTab==='progress'&&edit)||
   (journalTab==='tests'&&event?.test)||
   (journalTab==='files'&&(edit||event?.file)))
 const scroll=feed.scrollTop
 const fragment=document.createDocumentFragment()
 for(const {time,edit,event} of visible.sort((a,b)=>a.event?.runtime&&b.event?.runtime?a.event.order-b.event.order:b.time-a.time)){
   if(journalTab==='progress'){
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
     stamp.textContent=new Date(time).toLocaleTimeString('vi-VN')
     row.append(stamp,summary,status)
     row.onclick=()=>window.explainLog(edit)
     fragment.append(row)
     continue
   }
   const row=document.createElement('div')
   row.className='journal-row'
   const entry=edit||event
   const [tag,title,detail]=window.journalCopy(entry)
   row.style.setProperty('--accent',entry.outside?'#69657b':window.stepLook(entry)[1])
   const part=(parent,tag,cls,value)=>{
     const el=document.createElement(tag)
     el.className=cls
     el.textContent=value
     parent.append(el)
     return el
   }
   part(row,'time','journal-time',Number.isFinite(time)?new Date(time).toLocaleTimeString('vi-VN'):'—')
   part(row,'span','log-category',tag)
   const content=part(row,'button','journal-action','')
   part(content,'b','log-title',title)
   if(detail)part(content,'span','log-detail',detail)
   content.title=[title,detail,entry.file].filter(Boolean).join(' · ')
   content.onclick=()=>window.explainLog(entry)
   const agent=window.explainActivity(entry).actor
   part(row,'span','log-agent',agent.split(' › ').at(-1)).title=agent
   fragment.append(row)
 }
 if(!visible.length){
   const empty=document.createElement('p')
   empty.className='journal-empty'
   empty.textContent={progress:'Khi một hàm thay đổi, chọn lần sửa tại đây để so sánh mã trước và sau.',logs:'Chưa có hoạt động.',tests:'Chưa ghi nhận lệnh kiểm thử.',files:'Chưa có tệp nào được ghi nhận.'}[journalTab]
   fragment.append(empty)
 }
 feed.replaceChildren(fragment)
 feed.scrollTop=scroll
}
const picker=document.querySelector('#repo')
picker.onchange=async()=>{
 selecting=true;picker.disabled=true
 try{
  const ok=window.codeBranchDesktop?await window.pywebview.api.select_project(picker.value):
    (await fetch('/api/select/'+picker.value,{method:'POST'})).ok
  if(!ok)throw Error('Không chọn được dự án')
  badge.textContent='Đang đổi dự án…'
  setTimeout(reloadApp,3000)
 }catch(error){badge.textContent=error.message;selecting=false;picker.disabled=false}
}
function reloadApp(){
 if(window.codeBranchDesktop)window.pywebview.api.reload_window()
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
async function refresh(){
 try{
 if(selecting)return
 const state=await get('/api/activity')
 if(projectKey&&state.project!==projectKey){reloadApp();return}
 const project=await get('/api/project')
 if(project.key!==state.project)return
 projectKey=project.key
 const fingerprint=JSON.stringify(project)
 if(!version){const index=await get('/api/map');start(index,project);version=index.version;document.querySelector('[data-journal=logs]').click()}
 if(fingerprint!==overviewKey){
 if(overviewKey)window.syncOverview(project)
 overviewKey=fingerprint
 picker.replaceChildren(new Option(project.root.split(/[\\/]/).at(-1)+' · Tự động','auto'))
 for(const [id,path] of Object.entries(project.options))picker.add(new Option(path.split(/[\\/]/).at(-1),id))
 picker.value=project.auto?'auto':project.key
 }
 const stale=version!==state.version
 if(Date.now()-state.updated*1000>15000)throw Error('stale')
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
 window.syncTrace(state)
 if(window.initialRun){const id=window.initialRun;await window.replayRun(id);window.initialRun=null}
 await window.refreshRuntime()
 const display=window.runSnapshot()||window.liveActivity(state)
 window.syncMap(next,display.changes||[],display.events||[])
 if(next)version=next.version
 const key=JSON.stringify([display.events,display.changes,stale])
 if(key!==previous&&!feed.contains(document.activeElement)&&!feed.matches(':hover')){
   previous=key
   journalState={events:display.events||[],changes:display.changes||[]}
   renderJournal()
   if(!runList.contains(document.activeElement)&&!runList.matches(':hover'))renderRuns()
 }
 }catch(err){if(!version&&err.message==='503'){badge.textContent='Đang lập chỉ mục…';return}badge.textContent='Đang kết nối lại';badge.classList.remove('connected');console.error(err)}
 finally{setTimeout(refresh,2000)}
}
if(window.codeBranchDesktop)window.addEventListener('pywebviewready',refresh,{once:true})
else refresh()
