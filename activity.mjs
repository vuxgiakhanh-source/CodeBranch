// Build a tree only from observed tool calls and saved revisions.
const tones={read:'#2869c7',write:'#8050ce',wait:'#af6209',done:'#098360',error:'#c33b4e',idle:'#758096'}
export function stepLook(e){
 if(e.failed||e.exit>0)return ['AlertCircle','#c32147']
 if(e.runtime)return [!e.parentCall?'Play':e.crossFile?'CodeXml':'Route',e.parentCall?(e.crossFile?'#067f73':'#215fbd'):'#693ace']
 if(e.stage&&e.file.includes('/tests/'))return ['FlaskConical','#9231af']
 if(e.stage&&e.file.startsWith('frontend/'))return ['PencilLine','#0966bd']
 if(e.document)return ['NotebookPen','#008362']
 if(e.test)return ['FlaskConical','#9a36bf']
 if(e.action||/sửa|ghi tệp/i.test(e.label))return ['PencilLine','#c13779']
 if(['Đọc tệp','Xem mã nguồn'].includes(e.label))return ['Eye','#1664cd']
 if(e.label==='Tra cứu tài liệu')return ['Globe','#b65b04']
 if(e.lifecycle)return ['Play','#6241bf']
 return ['Terminal','#36516c']
}
const actor=e=>e.ambiguous?'Nhiều nguồn':e.agent||(e.codex?'Codex':'Chưa rõ nguồn')
export function scopeLiveActivity(state,allSources=false){
 if(allSources||!state.currentAgents?.length)return state
 const current=new Set(state.currentAgents)
 const inSession=event=>current.has(actor(event))
 return {...state,agents:state.currentAgents,events:state.events.filter(inSession),changes:state.changes.filter(inSession)}
}
const timeOf=e=>typeof e.time==='number'?e.time*1000:Date.parse(e.time)||0
const stamp=e=>e.review?'—':new Date(timeOf(e)).toLocaleTimeString('vi-VN')
function stateOf(e,now){
 if(e.runtime)return [e.failed?'error':e.running?'wait':e.result!=null?'done':'idle',e.state]
 if(e.excerpt)return ['done','Đã đối chiếu']
 if(e.document)return ['done','Đã đối chiếu']
 if(e.failed)return ['error','Công cụ báo lỗi']
 if(e.lifecycle)return [e.lifecycle==='task_started'?'read':'idle',e.task?'Lượt '+String(e.task).slice(-6):e.state]
 if(e.state==='Chưa rõ kết quả')return ['idle',e.state]
 if(e.action||e.saved)return ['write','Đã lưu']
 if(e.review&&!Number.isInteger(e.exit))return [e.state==='Đang chạy'?'wait':'idle',e.state]
 if(Number.isInteger(e.exit))return e.exit===0?['done','Thành công']:['error','Lỗi '+e.exit]
 if(e.state==='Đã phản hồi')return ['read','Đã phản hồi']
 if(now-timeOf(e)>120000)return ['idle','Chưa rõ kết quả']
 if(/sửa|ghi/i.test(e.label))return ['write','Yêu cầu sửa']
 if(/Đọc|Tìm|Liệt kê|Kiểm tra Git/.test(e.label))return ['read','Đang đọc']
 return ['wait','Chờ phản hồi']
}
const areas=new Map([['frontend','Giao diện'],['backend','Máy chủ'],['interface','Giao diện'],['tests','Kiểm thử'],['docs','Tài liệu']])
function describe(e){
 if(!e)return 'Chờ hoạt động'
 const file=e.file?.split('/').at(-1)
 if(e.runtime)return '#'+e.order+' · '+e.fn+'()'
 if(e.stage)return e.stage
 if(e.document)return e.topic||'Cập nhật tài liệu'
 if(e.label==='Đọc tệp'&&subjectOf(e))return 'Đọc mã '+subjectOf(e)
 if(e.action)return e.action+' '+(e.name?e.name+'()':file||'tệp')
 if(e.test)return 'Kiểm thử '+(file?.replace(/\.test\.[^.]+$/,'')||e.test.split(/[\\/]/).at(-1).replace(/^python(?:.exe)? -m /,''))
 if(e.label==='Chạy tác vụ JavaScript')return 'Chạy JavaScript'
 if(e.label==='Gọi công cụ')return 'Gọi công cụ'
 return (e.label==='Kiểm tra mã JavaScript'&&file?'Kiểm tra':e.label)+(file?' '+file:'')
}
function outstanding(items){
 const seen=new Set(),errors=[]
 for(const e of items){
   if(!Number.isInteger(e.exit)&&!e.failed)continue
   const key=JSON.stringify([e.test||e.label,e.file||''])
   if(!seen.has(key)&&e.exit!==0)errors.push(e)
   seen.add(key)
 }
 return errors
}
export function activityTree({agents,events,changes,session,studio,replay,viewportWidth,selection},level,folds,now=Date.now()){
 const items=[...events,...changes].sort((a,b)=>timeOf(b)-timeOf(a)||(b.order||0)-(a.order||0))
 if(items.length&&items.every(e=>e.runtime))return runtimeTree(items,folds,viewportWidth,selection)
 const root={id:'session',kind:'session',label:'Bắt đầu',subtitle:session?'Phiên '+session:items.length+' mốc ghi nhận',children:[],color:'#6552bf',items}
 const byName=new Map()
 for(const name of new Set([...agents,...items.map(actor)])){
   const own=items.filter(e=>actor(e)===name)
   const errors=outstanding(own)
   const first=own[0]
   const role=own.find(e=>e.role)?.role
   const current=own.slice(0,own.findIndex(e=>e.lifecycle==='task_started')+1||own.length)
   const work=current.filter(e=>!e.lifecycle)
   const e=work.find(e=>e.state==='Đã gọi'&&now-timeOf(e)<120000)||work[0]||first
   const [tone,status]=e?stateOf(e,now):['idle','Chưa có hoạt động']
   const result=errors.length?'Còn lỗi · '+describe(errors[0]):first?.lifecycle==='turn_aborted'?'Lượt đã dừng':
     first?.lifecycle==='task_complete'?(e?.exit===0?'Đã xong · Mã 0':'Đã kết thúc lượt'):status
   const nick=name.includes(' › ')?name.split(' › ').at(-1).split(' · ')[0]:name
   const area=areas.get(role)||role?.replaceAll('_',' ')

   const node={tone:errors.length?'error':tone,id:'agent:'+name,kind:'agent',label:nick,subtitle:describe(e),summary:result,area,errors,
     color:errors.length?tones.error:tones[tone],items:own,children:[],name,stamp:e?.time}
   byName.set(name,node)
 }
 const sequence=studio&&level===1&&byName.size>0
 for(const [name,node] of byName){
   const parent=byName.get(name.split(' › ').slice(0,-1).join(' › '))||root
   parent.children.push(node)
   const own=node.items
   const pending=own.some(e=>e.state==='Đã gọi'&&now-timeOf(e)<120000)
   const folded=folds.get(name)??(!pending&&own.length>0&&(own[0].lifecycle==='task_complete'||now-timeOf(own[0])>60000))
   node.active=pending;node.open=level>0&&!folded
   node.folder=own.length>0
   if(level===0||!own.length)continue
   const compact=level===1&&byName.size>2&&!folds.has(name)
   const limit=compact?(folded&&own[0]?.lifecycle==='task_complete'?0:1):folded?1:level===2?6:3
   const highlights=replay&&level===1&&!folds.has(name)?keySteps(own):[]
   let visible=highlights.length?highlights:own.filter((e,i)=>node.errors.includes(e)||i<limit||(e.state==='Đã gọi'&&now-timeOf(e)<120000))
   const repeats=new Map()
   if(sequence){
     const work=own.filter(e=>!e.lifecycle)
     // Fold only adjacent, successful tool records with an explicit common scope.
     const compactWork=[]
     let head=null
     for(const entry of work){
       const plain=entry.task&&entry.run&&!entry.ambiguous&&!entry.failed&&!entry.exit&&!entry.file&&!entry.test&&!entry.action&&!entry.patchFiles?.length&&entry.label==='Chạy tác vụ JavaScript'&&entry.state==='Đã phản hồi'
       if(plain&&head&&head.task===entry.task&&head.run===entry.run){
         repeats.set(head,(repeats.get(head)||1)+1)
       }else{
         head=plain?entry:null
         compactWork.push(entry)
       }
     }
     const chosen=new Set([...highlights,...compactWork.slice(0,work.length<=5||!highlights.length?5:1),...node.errors,
       ...work.filter(e=>e.patchFiles?.length>1)])
     if(selection)chosen.add(selection)
     if(selection||highlights.length){
       for(const [first,count] of repeats){
         const i=work.indexOf(first)
         if(work.slice(i+1,i+count).some(e=>chosen.has(e)))repeats.delete(first)
       }
     }
     node.expanded=folds.get(node.id+'/all')===true
     node.open=folds.get(name)!==true
     node.canExpand=node.open&&work.some(e=>!chosen.has(e))
     node.folder=work.length>0
     visible=node.open?work.filter(e=>node.expanded||chosen.has(e)).reverse():[]
     node.subtitle=!work.length?node.summary:!node.open?work.length+' thao tác · Đã thu gọn':
       visible.length===work.length?work.length+' thao tác theo thời gian':
       visible.length+' trong '+work.length+' thao tác · Theo thời gian'
   }
   let stepNumber=0
   for(const e of visible){
     const [tone,status]=stateOf(e,now)
     const id=node.id+'/'+JSON.stringify([e.id,e.time,e.file,e.owner,e.name])
     const file=e.file?.split('/').at(-1)
     const label=describe(e)
     const short=e.document?'Bổ sung tài liệu':e.label==='Đọc tệp'&&subjectOf(e)?'Đọc mã nguồn':label
     const caption=e.stage?file:e.document?e.topic||file:e.label==='Đọc tệp'&&subjectOf(e)?'Phần '+subjectOf(e):stamp(e)+' · '+status
     const step={id,kind:e.test?'test':'step',label:short,subtitle:caption,color:stepLook(e)[1],tone,
       stamp:e.time,event:e,children:[],active:e.state==='Đã gọi'&&tone!=='idle'}
     if(sequence){
       step.number=++stepNumber
       if(!node.expanded&&repeats.has(e)){
         step.repeat=repeats.get(e)
         step.label='Chạy JavaScript × '+step.repeat
       }
       if(e.patchFiles?.length>1)step.label='Yêu cầu sửa '+e.patchFiles.length+' tệp'
       step.status=status
       step.subtitle=[stamp(e),e.patchFiles?.length>1?status:file&&!short.includes(file)?file:null].filter(Boolean).join(' · ')
     }
     node.children.push(step)
     if(level===2&&e.file)step.children.push({id:id+'/file',kind:'file',label:e.file.split('/').at(-1),
       subtitle:e.diff?.split('\n').find(l=>/^[+-][^+-]/.test(l))||e.file,color:step.color,children:[],event:e,active:step.active,stamp:e.time})
   }
 }
 if(sequence){
   return agentFlow(root,byName,folds,viewportWidth)
 }
 const nodes=[]
 let row=0
 function visit(n,parent,depth){
   n.parent=parent?.id
   n.x=depth*272
   nodes.push(n)
   for(const child of n.children)visit(child,n,depth+1)
   n.y=n.children.length?(n.children[0].y+n.children.at(-1).y)/2:row++*88
   n.active=!!n.active||n.children.some(c=>c.active)
   n.classes='trace '+n.kind+' '+(n.kind==='session'?'top ':'')+(n.active?'pulse':'')
   n.title=[n.name||n.label,n.area,n.subtitle,n.summary,n.event?.file,n.event?.task?'Nhiệm vụ '+String(n.event.task).slice(-8):''].filter(Boolean).join(' · ')
 }
 visit(root,null,0)
 return nodes
}

export function explainActivity(e,now=Date.now()){
 if(!e)return {heading:'Chờ hoạt động',actor:'Chưa có nguồn',status:'Chưa có dữ liệu',text:'Chọn dự án có phiên AI. Khi có bước mới, phần giải thích sẽ hiện tại đây.',tone:'idle'}
 const source=actor(e)
 const [tone,status]=stateOf(e,now)
 const heading=describe(e)
 const target=e.file?' trong '+e.file.split('/').at(-1):''
 let text=''
 if(e.action)text=e.reasons?.[0]||'Mở bản so sánh để xem các dòng đã đổi.'
 else if(e.testSummary)text=e.test+' · '+e.testSummary
 else if(e.saved)text='Công cụ xác nhận đã lưu'+target+'.'
 else if(e.test)text='Lệnh '+e.test+' kiểm tra mã'+target+'. '+(e.exit===0?'Lệnh kết thúc với mã 0.':Number.isInteger(e.exit)?'Lệnh trả về mã '+e.exit+'. Hãy kiểm tra đầu ra của bài test.':'Nhật ký chưa có mã thoát để kết luận.')
 else if(e.lifecycle==='task_complete')text='Agent đã kết thúc lượt này. Xem sự kiện kiểm thử đã ghi trong tab Kết quả.'
 else if(e.lifecycle==='task_started')text='Agent vừa nhận việc. Các bước cụ thể sẽ hiện khi công cụ được gọi.'
 else if(e.lifecycle==='turn_aborted')text='Lượt này đã dừng trước khi có thông báo hoàn tất.'
 else if(e.label==='Sửa giao diện')text='Agent yêu cầu chỉnh phần hiển thị'+target+'. Xem tab Tệp liên quan để đối chiếu các tệp được nhắc tới.'
 else if(e.label==='Đóng gói giao diện')text='Agent đang gom các thành phần giao diện và kiểu hiển thị thành bản mà ứng dụng có thể mở.'
 else if(e.label==='Kiểm tra ứng dụng')text='Agent mở ứng dụng ở chế độ kiểm thử để kiểm tra các thao tác trên sơ đồ.'
 else if(e.label==='Tra cứu tài liệu')text='AI tìm thông tin trên mạng để tham khảo. Bước tra cứu này không sửa tệp trong dự án.'
 else if(e.label==='Chạy tác vụ JavaScript')text='Codex dùng JavaScript để gọi công cụ. Nhật ký chưa nêu rõ tệp đích hoặc mục đích của lệnh này.'
 else if(e.label==='Xem mã nguồn'||e.label==='Đọc tệp')text='Agent yêu cầu đọc nội dung'+target+'. Thao tác đọc không thay đổi mã.'
 else if(e.label==='Tìm trong mã')text='Agent đang tra cứu vị trí trong mã nguồn. Chưa có bằng chứng sửa tệp từ bước này.'
 else if(e.label==='Đã lưu tệp')text='Trình soạn thảo đã báo lưu tệp. Xem mục Lần sửa để kiểm tra những hàm đã thay đổi.'
 else if(/sửa|ghi tệp/i.test(e.label))text='Agent đã yêu cầu thay đổi mã'+target+'. Chỉ khi phát hiện nội dung đã lưu, CodeBranch mới ghi nhận lần sửa.'
 else if(e.label==='Giao việc cho agent')text='Agent yêu cầu giao một phần công việc cho agent con. Mở nhánh con để theo dõi các bước tiếp theo.'
 else if(e.label==='Kiểm tra cú pháp')text='Lệnh kiểm tra xem mã'+target+' có lỗi cú pháp hay không.'
 else text='Nhật ký ghi nhận thao tác “'+e.label+'”'+target+'. '+(Number.isInteger(e.exit)?'Lệnh trả về mã '+e.exit+'.':e.failed?'Công cụ đã báo lỗi.':'Chưa đủ dữ liệu để xác định tác động lên mã.')
 if(e.runtime)text=e.file.split('/').at(-1)+(e.line?' · dòng '+e.line:'')
 if(e.description)text=e.description
 if(e.label==='Đọc tệp'&&subjectOf(e))text='Agent xem mã xử lý '+subjectOf(e)+'. Bước này chỉ đọc tệp, chưa ghi nhận thay đổi.'
 return {heading,actor:source,status,tone,text,time:stamp(e)}
}

const titles={session:'Bắt đầu',agent:'Vai trò của agent',execution:'Thực thi',timeline:'Timeline',logs:'Nhật ký',tests:'Kết quả',files:'Tệp liên quan',progress:'Thay đổi mã',file:'Tệp liên quan',graph:'Sơ đồ luồng'}
const fileNames={js:'mã JavaScript',jsx:'giao diện React',tsx:'giao diện React',ts:'mã TypeScript',java:'mã Java',py:'mã Python',go:'mã Go',css:'kiểu hiển thị',html:'cấu trúc giao diện',mjs:'mô-đun JavaScript',cjs:'mô-đun JavaScript'}
export function explainPart(kind,items,event,node={}){
 const info=explainActivity(event)
 const group=items.filter(a=>!event?.task||a.task===event.task)
 const work=group.filter(a=>!a.lifecycle)
 const file=event?.file?.split('/').at(-1)
 const agent=node?.name||info.actor
 const who=agent.split(' › ').at(-1).split(' · ')[0]
 const names=[...new Set(work.map(actor))]
 const files=[...new Set(work.map(e=>e.file).filter(Boolean))]
 const tests=work.filter(e=>e.test)
 const failed=work.filter(e=>e.failed||e.exit>0)
 const actions=work.filter(e=>e.action)
 const last=work[0],first=work.at(-1)
 const tools=[...new Set(work.slice(0,6).reverse().map(describe))]
 let heading=titles[kind]||info.heading
 let text=info.text
 let highlight=event?.action?(info.text.match(/\b[\w$]+\.[\w$]+\b/)?.[0]||info.text.match(/\d+ dòng/)?.[0]):file||event?.test||who
 const result=event?.failed?'Công cụ báo lỗi':Number.isInteger(event?.exit)?(event.exit===0?'Lệnh trả về mã 0':'Mã lỗi '+event.exit):info.status
 const empty='Chưa có dữ liệu cho phần này trong lượt đang xem.'
 switch(kind){
 case 'session':
   text=first?'Bước đầu tiên còn trong nhật ký là '+describe(first)+'. '+names.length+' nguồn đã tham gia lượt này. Các nhánh phía sau cho biết ai thực hiện từng bước.':'Đây là nơi bắt đầu khi một AI nhận việc. '+empty
   highlight=first?describe(first):'';break
 case 'agent':
   heading=who+(node.area?' · '+node.area:'')
   text=work.length?who+' có '+work.length+' thao tác trong lượt này. '+(node.area?'Phần phụ trách được ghi là '+node.area+'. ':'')+'Gần nhất, '+describe(last)+'. '+explainActivity(last).text:who+' chưa có thao tác riêng được ghi nhận.'
   highlight=last?describe(last):who;break
 case 'execution':
   text=tools.length?'Các bước gần đây của '+who+' theo thứ tự ghi nhận: '+tools.join(' → ')+'. '+(failed.length?failed.length+' thao tác báo lỗi.':actions.length?actions.length+' lần thay đổi hàm đã được ghi nhận.':'Chọn từng bước để xem kết quả cụ thể.'):empty
   highlight=tools.at(-1);break
 case 'graph':
   text='Đọc từ trái sang phải. Bắt đầu là lúc nhận việc. Mỗi nhánh cho biết agent nào thực hiện thao tác nào.'+(last?' Bước gần nhất là '+describe(last)+'.':'')
   highlight=last?describe(last):'Bắt đầu';break
 case 'timeline':
   text=first?'Các mốc đi từ cũ đến mới. Đầu tiên là '+describe(first)+'. Gần nhất là '+describe(last)+'. Bấm một mốc để xem công việc tại thời điểm đó.':empty
   highlight=last?describe(last):'';break
 case 'logs':
   text=last?'Nhật ký hiển thị bước mới nhất ở trên. '+describe(last)+'. '+explainActivity(last).text:empty
   highlight=last?describe(last):'';break
 case 'tests':
   text=work.length?'Có '+tests.length+' lệnh kiểm thử và '+failed.length+' thao tác báo lỗi trong các mốc đang xem. '+(failed.length?'Kiểm tra bước '+describe(failed[0])+'.':'Mã 0 chỉ xác nhận lệnh tương ứng chạy thành công.'):'Chưa có kết quả. Không thể kết luận các bài kiểm thử đã qua.'
   highlight=failed.length?describe(failed[0]):'Mã 0';break
 case 'files':
   text=files.length?'Có '+files.length+' tệp được nhắc tới. '+files[0].split('/').at(-1)+' xuất hiện gần nhất. Một lần đọc tệp chưa chứng minh AI đã sửa tệp đó.':'Chưa thấy đường dẫn tệp trong các bước của lượt này.'
   highlight=files[0]?.split('/').at(-1);break
 case 'progress':
   text=actions.length?'Có '+actions.length+' lần thay đổi hàm. Gần nhất là '+describe(actions[0])+'. Bấm Xem thay đổi để so sánh nội dung trước và sau.':'Chưa phát hiện thay đổi hàm đã lưu. Các yêu cầu sửa vẫn được ghi trong Logs.'
   highlight=actions.length?describe(actions[0]):'';break
 case 'file':
   heading=file||heading
   text=file?'Tệp '+file+' chứa '+(fileNames[file.split('.').at(-1)]||'dữ liệu dự án')+'. '+info.text:empty
   break
 default:
   if(event?.test)heading='Kiểm thử · '+event.test
   if(file&&!subjectOf(event)&&event?.label==='Đọc tệp')text=who+' đọc '+file+' để xem nội dung '+(fileNames[file.split('.').at(-1)]||'của tệp')+'. Thao tác này không ghi đè nội dung.'
 }
 if(event?.document&&(!kind||kind==='step')){
   heading='Tài liệu thay đổi gì?'
   highlight=event.topic
 }
 if(event?.stage&&(!kind||kind==='step'))highlight='makeup'
 if(event?.label==='Tra cứu tài liệu')highlight='tìm thông tin trên mạng'
 if(subjectOf(event||{})&&event?.label==='Đọc tệp')highlight=subjectOf(event)
 return {...info,heading,text,highlight,result}
}

export function parseDiff(diff){
 let before=1,after=1
 const rows=[]
 const lines=diff.split('\n')
 if(lines[0]?.startsWith('--- ')&&lines[1]?.startsWith('+++ '))lines.splice(0,2)
 for(const line of lines){
   const match=/^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line)
   if(match){before=+match[1];after=+match[2];if(rows.length)rows.push({kind:'gap',code:'…'});continue}
   const sign=line[0]
   if(!['+','-',' '].includes(sign))continue
   rows.push({before:sign==='+'?'':before++,after:sign==='-'?'':after++,kind:sign==='+'?'add':sign==='-'?'remove':'context',sign,code:line.slice(1)})
 }
 return rows
}

const subjects={
 change_password:'đổi mật khẩu',reset_password:'đặt lại mật khẩu',login:'đăng nhập',logout:'đăng xuất',
 auth:'xác thực',students:'học sinh',teacher:'giáo viên',imports:'nhập dữ liệu',dashboard:'tổng quan',
 exams:'bài kiểm tra',attendance:'điểm danh',classes:'lớp học',schedule:'thời khóa biểu',notifications:'thông báo'
}
function subjectOf(e){
 return (e.file||'').split('/').reverse().map(p=>subjects[p.replace(/\.[^.]+$/,'')]).find(v=>typeof v==='string')
}
export function runTitle(e){
 if(!e)return 'Chờ hoạt động'
 if(e.runtime)return 'Thực thi · '+e.title
 if(e.excerpt)return e.excerpt
 if(e.document)return e.topic?'Bổ sung tài liệu về '+e.topic.toLocaleLowerCase('vi'):'Cập nhật tài liệu dự án'
 const subject=subjectOf(e)
 if(subject&&e.label==='Đọc tệp')return 'Đọc mã '+subject
 if(e.action&&subject)return 'Thay đổi phần '+subject
 return describe(e)
}
export function keySteps(items){
 const chronological=items.filter(e=>!e.outside&&!e.lifecycle).reverse()
 const chosen=[]
 for(const e of chronological){
   if(e.stage||e.action||e.document||e.test||e.failed||e.exit>0||e.label==='Đọc tệp'&&e.file||e.label==='Tra cứu tài liệu'){
     const key=[e.agent,e.label,e.file,e.name,e.test].join('/')
     if(chosen.at(-1)?.key!==key||e.action||e.document)chosen.push({key,e})
   }
 }
 return chosen.map(c=>c.e)
}

// Only interpret complete, simple declarations. Never execute recorded code.
function signature(lines,name){
 const src=lines.join('\n').replace(/^\s*(?:@[^\n]+\n\s*)*/,'')
 const m=/^(?:[\w$.[\]<>?]+\s+)*?([\w$]+)\s*(?:=\s*(?:async\s*)?)?\(([^()]*)\)\s*(?::|=>|\{|->|$)/.exec(src)
 if(!m||m[1]!==name||/[{}()[\]<>]|['"][^'"]*,/.test(m[2]))return null
 const args=[]
 for(const part of m[2].split(',').map(s=>s.trim()).filter(Boolean)){
   if(['self','cls','*','/'].includes(part))continue
   const p=/^([\w$]+)(\?)?(?:\s*:\s*([\w.| ]+))?(?:\s*=\s*(.+))?$/.exec(part)
   if(!p)return null
   const [,key,opt,type,def]=p
   const value=def&&(/^(?:-?\d+(\.\d+)?|true|false|null|none|undefined|''|"")$/i.test(def)?def:'ẩn giá trị')
   args.push({key,info:[type?.trim(),value?'mặc định '+value:opt?'tùy chọn':''].filter(Boolean).join(' · ')})
 }
 return args
}
export function argumentChanges(e){
 if(!e.action||!e.name)return []
 const rows=parseDiff(e.diff||'')
 const sides=['before','after'].map(side=>{
   if(side==='before'&&e.action==='Thêm'||side==='after'&&e.action==='Xóa')return []
   if(e.headers?.[side])return signature(e.headers[side],e.name)
   const part=rows.slice(0,rows.findIndex(r=>r.kind==='gap')<0?rows.length:rows.findIndex(r=>r.kind==='gap')).filter(r=>r[side])
   return part[0]?.[side]===1?signature(part.map(r=>r.code),e.name):null
 })
 const [old,next]=sides
 if(!old||!next)return []
 const out=[]
 for(const [i,p] of next.entries()){
   const j=old.findIndex(v=>v.key===p.key)
   const desc=p.key+(p.info?' · '+p.info:'')
   if(j<0)out.push(['Thêm',desc])
   else if(old[j].info!==p.info)out.push(['Đổi',p.key+' · '+(old[j].info||'chưa ghi rõ')+' → '+(p.info||'không còn khai báo')])
   else if(i!==j)out.push(['Vị trí',p.key+' · '+(j+1)+' → '+(i+1)])
 }
 for(const p of old)if(!next.some(v=>v.key===p.key))out.push(['Bỏ',p.key+(p.info?' · '+p.info:'')])
 return out.length?out:[['Đầu vào',next.map(p=>p.key+(p.info?' ('+p.info+')':'')).join(', ')||'Không có tham số']]
}
export function journalCopy(e){
 const fail=e.failed||e.exit>0
 const file=e.file?.split('/').at(-1)
 let tag='Thao tác',title=e.label,detail=file
 if(e.runtime)return [e.failed?'Lỗi':'Gọi #'+e.order,e.fn+'('+e.arguments.map(a=>a.value).join(', ')+')',file+' · '+(e.result??e.state)]
 if(e.stage)return ['Sửa mã',e.stage,file]
 if(e.action){
   const first=argumentChanges(e)[0]
   tag=e.action
   title=e.action+' hàm '+e.name
   detail=[file,first&&first[0]!=='Đầu vào'?first.join(' '):e.reasons?.[0]].filter(Boolean).join(' · ')
 }else if(e.document){tag='Tài liệu';title='Bổ sung '+(e.topic?'mục “'+e.topic+'”':'nội dung')}
 else if(e.outside){tag='Ngoài dự án';title=e.label==='Sửa ngoài dự án'?'Yêu cầu sửa tệp ở thư mục khác':'Chạy lệnh ở thư mục khác'}
 else if(e.lifecycle){tag='Phiên';title=e.lifecycle==='task_complete'?'Đã kết thúc lượt làm việc':e.label}
 else if(e.test){tag='Kiểm thử';title=e.exit===0?'Kiểm thử đạt':fail?'Kiểm thử thất bại':'Chạy kiểm thử';detail=e.test}
 else if(e.label==='Đọc tệp'){tag='Đọc';title=subjectOf(e)?'Xem cách xử lý '+subjectOf(e):'Xem nội dung tệp'}
 else if(e.label==='Tra cứu tài liệu'){tag='Tra cứu';title='Tìm tài liệu trên mạng'}
 else if(/sửa/i.test(e.label))tag='Chỉnh sửa'
 return [fail?'Lỗi':tag,title,detail]
}

export function fileJourney(items,selected,archive){
 const events=items.filter(e=>!e.outside&&!e.lifecycle&&(archive||(selected?.task?e.task===selected.task:!e.task)))
 return events.sort((a,b)=>timeOf(a)-timeOf(b)||(a.order||0)-(b.order||0)).flatMap(event=>
   (event.patchFiles?.length?event.patchFiles:event.file?[event.file]:[]).map(file=>({event,file})))
}

// Each agent owns a lane. File branches describe one request, not extra commands.
function agentFlow(root,byName,folds,viewportWidth){
 const nodes=[]
 const fileWidth=226,filePitch=fileWidth+18
 const multi=byName.size>1
 const cardWidth=multi?328:Math.max(318,Math.min(454,(viewportWidth||510)-56))
 function place(n,parent,cx,y,width){
   nodes.push({...n,parent,sequence:true,width,x:cx-width/2,y,
     classes:'trace sequence '+n.kind+(['agent','session'].includes(n.kind)?' top':''),
     title:[n.label,n.subtitle,n.status,n.routeFile||n.event?.file].filter(Boolean).join(' · ')})
 }
 function measure(agent){
   agent.steps=agent.children.filter(n=>n.event)
   agent.branches=agent.children.filter(n=>n.kind==='agent')
   let width=cardWidth
   for(const step of agent.steps){
     const files=step.event.patchFiles||[]
     if(files.length<2)continue
     step.fileBranch=true
     step.expanded=folds.get(step.id+'/files')??files.length<=3
     if(step.expanded)width=Math.max(width,files.length*filePitch-18)
   }
   agent.span=width+28+agent.branches.reduce((sum,n)=>sum+measure(n),0)
   agent.lane=width+28
   return agent.span
 }
 function draw(agent,parent,left,y){
   const cx=left+agent.lane/2
   place(agent,parent,left+agent.span/2,y,cardWidth)
   let branchLeft=left+agent.lane
   for(const child of agent.branches){
     draw(child,agent.id,branchLeft,y+108)
     branchLeft+=child.span
   }
   let sources=[agent.id]
   for(const step of agent.steps){
     y+=108
     place({...step,sources},sources[0],cx,y,cardWidth)
     sources=[step.id]
     if(!step.fileBranch||!step.expanded)continue
     y+=108
     const files=step.event.patchFiles
     sources=files.map((file,i)=>{
       const id=step.id+'/file/'+i
       const unresolved=file.includes('${')
       place({id,kind:'file',routeFile:file,event:step.event,color:'#326990',
         label:unresolved?'Chưa rõ tên tệp':file.split('/').at(-1),
         subtitle:unresolved?'Đường dẫn động':file.split('/').slice(0,-1).join('/')||'Thư mục gốc'},
         step.id,cx+(i-(files.length-1)/2)*filePitch,y,fileWidth)
       return id
     })
   }
 }
 const total=root.children.reduce((sum,n)=>sum+measure(n),0)
 if(multi)place({...root,label:'Phiên AI',subtitle:byName.size+' tác nhân'},undefined,total/2,0,232)
 let left=0
 for(const agent of root.children){
   draw(agent,multi?root.id:undefined,left,multi?108:0)
   left+=agent.span
 }
 return nodes
}

function runtimeTree(items,folds,viewportWidth=1440,selection){
 const groups=executionGroups(items)
 const group=groups.find(g=>g.calls.includes(selection))
 const labels=new Map()
 for(const g of group?[group]:groups){
   if(!g.excel)continue
   labels.set(g.root,'Nhận tệp Excel')
   for(const step of g.steps)for(const e of step.calls)labels.set(e,step.label)
 }
 const nodes=[],byId=new Map()
 for(const e of group?.calls||[...items].sort((a,b)=>a.order-b.order)){
   const parent=byId.get(e.parentCall)
   e.crossFile=!!parent&&parent.event.file!==e.file
   const label='#'+e.order+' · '+e.fn+'()'
   const n={id:'call-'+e.id,kind:'step',event:e,items,label,subtitle:e.file.split('/').at(-1)+(e.line?' · '+e.line:''),
     stageLabel:labels.get(e),parent:parent?.id,children:[],color:stepLook(e)[1],tone:stateOf(e)[0],active:e.running,
     title:label+' · '+e.file,classes:'trace sequence step runtime'+(parent?'':' top'),sequence:true,
     depth:parent?parent.depth+1:0,hidden:parent?.hidden||parent?.expanded===false,
     expanded:!folds.get('call-'+e.id)}
   byId.set(e.id,n)
   nodes.push(n)
   if(parent)parent.children.push(n)
 }
 // Keep a single reading direction even when no group is selected.
 const visible=nodes.filter(n=>!n.hidden)
 const indent=34
 const minimum=288+indent*nodes.reduce((d,n)=>Math.max(d,n.depth),0)
 const width=Math.max(minimum,Math.min(760,viewportWidth-56))
 let y=0
 const stack=nodes.filter(n=>!n.parent).reverse()
 while(stack.length){
   const n=stack.pop()
   n.callBranch=n.children.length>0
   n.x=n.depth*indent
   n.width=width-n.x
   n.y=y
   y+=76
   if(n.parent){
     const parent=byId.get(n.event.parentCall)
     n.railStart=parent.lastRow??parent.y+64
     parent.lastRow=n.y+32
   }
   if(n.expanded)for(let i=n.children.length-1;i>=0;i--)stack.push(n.children[i])
 }
 return visible
}

function businessName(e,contract){
 if(contract&&e.fn==='python_contract')return 'Đọc chữ ký hàm Python'
 if(contract&&e.fn==='visit')return 'Duyệt cây cú pháp'
 const verbs={read:'Đọc',load:'Nạp',save:'Lưu',insert:'Thêm',validate:'Kiểm tra',parse:'Phân tích',create:'Tạo',update:'Cập nhật',delete:'Xóa',fetch:'Lấy',get:'Lấy',check:'Kiểm tra',process:'Xử lý',send:'Gửi',find:'Tìm',write:'Ghi',import:'Nhập',export:'Xuất'}
 const nouns={user:'người dùng',users:'người dùng',students:'học sinh',data:'dữ liệu',file:'tệp',rows:'các dòng',email:'email'}
 const [verb,...rest]=String(e.fn||'').replace(/([a-z])([A-Z])/g,'$1_$2').toLowerCase().split('_')
 return Object.hasOwn(verbs,verb)&&rest.length?verbs[verb]+' '+rest.map(x=>Object.hasOwn(nouns,x)?nouns[x]:x).join(' '):'Gọi hàm '+e.fn
}
function recordedResult(e){
 const result=String(e.result??'')
 if(/^(None|null|true|false|-?[0-9]{1,9})$/i.test(result))return 'Trả về '+result
 if(/^(dict|tuple|list|set) · [0-9]+ phần tử$/.test(result))return 'Trả về '+result.split(' · ')[1]
 return result?'Đã trả về':'Chưa ghi nhận đầu ra'
}

// Group recorded calls by ancestry, preserving the order of independent roots.
export function executionGroups(items){
 const calls=items.filter(e=>e.runtime).sort((a,b)=>a.order-b.order)
 const groups=[],owners=new Map()
 for(const e of calls){
   let group=owners.get(e.parentCall)
   if(!group){group={root:e,calls:[],steps:[]};groups.push(group)}
   owners.set(e.id,group)
   group.calls.push(e)
 }
 for(const g of groups){
   g.excel=g.root.fn==='upload'&&g.root.file.endsWith('students/teacher/imports/router.py')
   const contract=g.root.fn==='python_contract'&&g.root.file?.split('/').at(-1)==='evidence.py'
   g.title=g.excel?'Nhận tệp Excel':businessName(g.root,contract)
   const process=g.calls.find(e=>e.fn==='process'&&e.parentCall===g.root.id)
   const stages=g.excel&&process?g.calls.filter(e=>e.parentCall===process.id&&['read_rows','validate','hash_password','insert'].includes(e.fn)):[]
   const visible=stages.length?stages:g.calls.filter(e=>e.parentCall===g.root.id)
   let validations=0
   for(const e of visible.length?visible:[g.root]){
     const last=g.steps.at(-1)
     if(last&&last.event.fn===e.fn&&last.event.file===e.file&&e.fn!=='validate'){
       last.calls.push(e)
       continue
     }
     const label=stages.length?({read_rows:'Đọc dữ liệu Excel',validate:validations?'Kiểm tra lại trước khi lưu':'Kiểm tra dữ liệu',hash_password:'Băm mật khẩu ban đầu',insert:'Ghi danh sách học sinh'})[e.fn]:businessName(e,contract)
     if(e.fn==='validate')validations++
     g.steps.push({event:e,label,calls:[e]})
   }
   g.outcome=g.calls.some(e=>e.failed)?'Có ngoại lệ':g.calls.some(e=>e.running)?'Đang chạy':
     g.calls.some(e=>e.limited)?'Ghi chưa đủ':g.excel?(stages.some(e=>e.fn==='insert')?'Đã gọi hàm lưu':'Không thấy lời gọi lưu'):recordedResult(g.root)
 }
 return groups
}
export function inspectTrace(items,focus,index,prefix=''){
 const path=e=>e.action&&e.file&&!e.file.startsWith(prefix)?prefix+e.file:e.file
 const file=path(focus)||''
 const name=focus.fn||focus.name
 const row=index.rows.findIndex(r=>prefix+r[0]===file&&r[1]===name&&
   (!focus.line||focus.line===r[2])&&(!focus.owner||focus.owner===r[4]))
 const before=[],after=[]
 const calls=items.filter(e=>e.runtime)
 const parent=focus.runtime&&calls.find(e=>e.id===focus.parentCall&&e.run===focus.run)
 if(parent)before.push(parent)
 if(focus.runtime)after.push(...calls.filter(e=>e.parentCall===focus.id&&e.run===focus.run))
 const related=[]
 if(row>=0)for(const [a,b,line] of index.calls||[]){
   if(a!==row&&b!==row)continue
   const r=index.rows[a===row?b:a]
   if(r)related.push({incoming:b===row,file:prefix+r[0],fn:r[1],owner:r[4],line:r[2],callerLine:line,staticOnly:true})
 }
 const same=taskItems(items,focus)
 const edits=same.filter(e=>e.action&&path(e)===file&&(!name||e.name===name&&(!focus.owner||focus.owner===e.owner)))
 return {file,prefix,row,before,after,related,edits,tests:same.filter(e=>e.test),path}
}

// Runs are project-scoped. A tool call may change state while retaining its identity.
export function observationKey(e){
 return JSON.stringify([e.run,e.task,e.agent,!!e.runtime,e.id,e.id==null?e.time:null,e.file,e.owner,e.name])
}
export function taskItems(items,focus){
 if(!focus)return []
 return items.filter(e=>e===focus||(!focus.ambiguous&&!e.ambiguous&&focus.task&&
   e.task===focus.task&&e.run===focus.run&&e.agent===focus.agent&&!!e.runtime===!!focus.runtime))
}
export function syncObservation(items,selected,follow){
 if(!follow&&selected){
   if(selected.staticOnly)return selected
   return items.find(e=>observationKey(e)===observationKey(selected))||selected
 }
 const head=items[0]
 if(!head)return null
 const change=e=>!e.lifecycle&&!e.outside&&!e.ambiguous&&!e.failed&&!(e.exit>0)&&
   (e.action||e.saved||e.patchFiles?.length||e.file&&/^Yêu cầu (sửa|ghi) tệp/.test(e.label||''))
 const active=head.task&&!head.runtime&&taskItems(items,head).find(e=>e.lifecycle)
 const focus=head.runtime||active?.lifecycle==='task_started'?head:
   items.find(e=>e.run&&e.task&&change(e))||head
 const scope=taskItems(items,focus)
 return scope.find(change)||scope.find(e=>!e.lifecycle&&(e.fn||e.name||e.file||e.patchFiles?.length))||
   scope.find(e=>!e.lifecycle)||focus
}
export function matchingCalls(origin,targets,prefix=''){
 if(!origin?.fileVersion||origin.ambiguous)return []
 return targets.filter(t=>{
   const [call,edit]=origin.runtime?[origin,t]:[t,origin]
   return call.runtime&&!call.ambiguous&&!call.outside&&call.aiRun&&call.aiRun===edit.run&&
     edit.task&&edit.name&&edit.file&&edit.action&&!edit.ambiguous&&!edit.outside&&
     call.fileVersion===edit.fileVersion&&call.file===(edit.file.startsWith(prefix)?edit.file:prefix+edit.file)&&
     call.qualified===[edit.owner,edit.name].filter(Boolean).join('.')
 })
}
export function evidence(items,focus){
 const scoped=taskItems(items,focus)
 const tests=scoped.filter(e=>e.test&&Number.isInteger(e.exit))
 const failed=scoped.filter(e=>e.failed||Number.isInteger(e.exit)&&e.exit!==0)
 const labels=[]
 if(scoped.some(e=>e.action&&!e.ambiguous))labels.push('Đã viết')
 if(focus?.runtime)labels.push(focus.running?'Đang chạy':'Đã chạy')
 if(tests.length)labels.push('Kiểm thử cùng tác vụ '+tests.filter(e=>e.exit===0).length+'/'+tests.length+' lệnh thành công')
 if(failed.length)labels.push(failed.length+' lỗi đã ghi')
 if(!focus?.runtime)labels.push('Chưa kiểm chứng nghiệp vụ')
 return labels.join(' · ')
}
