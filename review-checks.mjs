import {coverage} from './review-tools.mjs'
import {changeStory,historySummary,testVerdict} from './flow-work.mjs'
import {comparisonRows} from './comparison.mjs'

const compact=(s,n=25)=>s.length<=n?s:s.slice(0,n-1).trimEnd()+'…'
const base=p=>p.split(/[\\/]/).pop()
const unique=values=>[...new Set(values.filter(Boolean))]
const failed=r=>r.state==='failed'||Number.isInteger(r.code)&&r.code!==0||r.test&&testVerdict(r).tone==='bad'
const visual=p=>/\.(tsx|jsx|s?css|less|html?|vue|svelte|fxml)$/i.test(p)
function requestLabel(s){
 return compact(s.replace(/banner học sinh/i,'banner').replace(/giữ nguyên logic mới/i,'Giữ cách hoạt động').replace(/^(?:hãy|giúp tôi|làm ơn)\s+/i,'').replace(/\b(lại hết mấy cái|cho tôi)\s*/gi,'').replace(/\s+nhé$/i,'').replace(/^./,c=>c.toUpperCase()))
}
function pageName(flow){
 const title=flow.title?.split(' · ')[0]
 return title||flow.route||flow.fn||base(flow.file)
}

export function reviewChecks({data={},history,text='',index,prefix='',flows=[]}){
 const saved=history&&historySummary(history.items.filter(e=>!e.ambiguous&&(!history.id||e.run===history.id)))
 const files=data.files?.length?data.files:(saved?.files||[]).map(path=>({path,edits:[]}))
 const rows=comparisonRows(data.files,history)
 const events=files.map(f=>({action:'Sửa',file:f.path}))
 const story=changeStory(flows,events,index,prefix)
 const runs=data.runs||[]
 const requests=text.trim()?coverage(text,files,runs):[]
 const tests=runs.filter(r=>r.test)
 const badRuns=runs.filter(failed)
 const errors=Math.max(badRuns.length,saved?.errors.length||0)
 const badTests=tests.filter(failed).length||saved?.tests.filter(t=>t.tone==='bad').length||0
 const latest=tests.length?testVerdict(tests.at(-1),data.editedAfterTest):saved?.tests[0]
 const problems=!!(errors||badTests||data.status==='failed'||data.attempts?.some(a=>a.status==='failed'))
 const changed=unique(rows.filter(r=>r.rank<=2).map(r=>r.right?.title||r.left?.title))
 const names=changed.length?changed.map(t=>t.replace(/^Banner · /,'')):unique(story.edited.map(f=>f.kind))
 const checks=[]
 function add(label,action,reason){
   if(!checks.some(c=>c.label===label&&c.action===action))checks.push({label,action,reason})
 }
 // Only treat actual call edges outside the edited set as indirect impact.
 for(const link of story.review){
   const flow=flows.find(f=>f.file===link.path&&f.route)
   const label=flow?pageName(flow):base(link.path)
   add(label,'Thử lại một thao tác từng chạy ổn ở đây với cùng dữ liệu mẫu. So sánh kết quả cũ và mới.',
     'Mã hiện tại gọi tới '+link.uses.map(base).slice(0,2).join(', '))
 }
 const indirect=checks.length
 if(requests.some(r=>r.manual))add('Yêu cầu cần giữ','Dùng cùng dữ liệu mẫu trên bản cũ và bản mới. Kiểm tra kết quả có giống nhau không.',requests.find(r=>r.manual).request)
 if(files.some(f=>visual(f.path)))add('Màn hình nhỏ','Thu hẹp cửa sổ. Kiểm tra chữ bị cắt, nút bị che và cuộn ngang.','Có thay đổi giao diện')
 for(const row of rows){
   const cell=row.right||row.left
   if(cell.title.startsWith('Banner · ')){
     add(cell.title.slice(9),'Mở trên điện thoại và máy tính. Kiểm tra tiêu đề, biểu tượng và nút ngay dưới banner.','Đã sửa banner')
   }
   for(const tip of row.part.tips.filter(Boolean))add(cell.title,tip[1],tip[0])
 }
 for(const f of story.screens){
   const name=pageName(f)
   if(!checks.some(c=>c.label===name))add(name,'Mở màn hình, thử thao tác chính rồi quay lại. Kiểm tra dữ liệu có còn đúng không.','Có liên kết trong mã hiện tại')
 }

 if(!checks.length&&files.length)add('Chức năng vừa sửa','Thử một trường hợp bình thường rồi thử dữ liệu trống. So sánh kết quả với yêu cầu.','Chưa nối được màn hình liên quan')
 const screens=flows.filter(f=>f.route&&!f.verb&&!f.javafx&&f.file)
   .map(f=>({path:f.route,file:f.file,affected:story.screens.includes(f)||story.review.some(c=>c.path===f.file)}))
   .sort((a,b)=>Number(b.affected)-Number(a.affected))
 return {screens,paths:story.screens.map(f=>f.route).filter(Boolean),requests,files,names:unique(names),runs,checks,indirect,problems,errors,badTests,latest,
    visual:files.some(f=>visual(f.path)),stale:!!data.editedAfterTest,
    tests:tests.length||saved?.tests.length||0,steps:saved?.steps.length||runs.length,
    status:data.status,previous:tests.slice(0,-1).some(failed),local:saved?.files.length}
}

export function decision(r,marks={},trials={}){
 const missing=r.requests.some((_,i)=>['no','partial'].includes(marks[i]))
 const confirmed=r.requests.filter((_,i)=>marks[i]==='yes').length
 const broken=r.checks.filter((_,i)=>trials[i]==='no').length
 const tried=r.checks.filter((_,i)=>trials[i]==='yes').length
 const result=(title,sub,tone)=>({title,sub,tone,confirmed,tried,broken})
 if(broken)return result('Bạn gặp lỗi',broken+' chỗ cần xem lại','bad')
 if(r.status==='inProgress')return result('AI đang làm','Chờ lượt kết thúc','live')
 if(r.stale)return result('Cần thử lại','Đã sửa sau khi thử','warn')
 if(r.latest?.tone==='bad')return result('Kiểm thử lỗi','Xem lệnh bị lỗi','bad')
 if(r.problems)return result('Có thao tác lỗi',r.previous?'Có lần thử trước lỗi':'Chưa rõ ảnh hưởng','bad')
 if(missing)return result('Chưa đúng ý','Bạn báo còn thiếu','bad')
 if(r.status==='interrupted')return result('Lượt đã dừng','Chưa đủ bằng chứng','warn')
 if(confirmed&&confirmed===r.requests.length)return result('Bạn đã duyệt',confirmed+' ý đã xác nhận','good')
 if(r.latest?.tone==='good')return result('Lần thử đạt','Cần đối chiếu yêu cầu','good')
 return result('Chưa xác nhận',r.tests?'Chưa rõ kết quả':'Chưa thấy kiểm thử','warn')
}
export {compact,requestLabel}
