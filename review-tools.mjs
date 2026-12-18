// A lexical match points to evidence. It never proves a business requirement.
const normalize=s=>s.replace(/(\p{Ll})(\p{Lu})/gu,'$1 $2').toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replaceAll('đ','d')
const words=s=>normalize(s).match(/[a-z0-9]+/g)||[]
const concepts=[['dang nhap','login'],['dang ky','register'],['quen mat khau','forgot password'],
 ['mat khau','password'],['dang xuat','logout'],['gio hang','cart'],['so dien thoai','phone'],
 ['tim kiem','search'],['tai khoan','account'],['thanh toan','payment'],['nap tien','deposit']]
function tokens(s){
 let text=normalize(s)
 for(const [vi,en] of concepts)text=text.replaceAll(vi,en)
 return words(text)
}
const ignored=new Set('hay giup toi minh ban va cho cac mot nhung can them sua doi lam tao kiem tra tinh nang file tep code trong tren voi khi de phan the add fix implement update change and for this please with from'.split(' '))
export function requirements(text){
 const lines=text.replace(/^(?:\s*&#(?:x20|32);)+/i,'').replace(/^\s*(?:[-*•]|\d+[.)])\s+(?:\[[ xX]\]\s*)?/gm,'').split(/(?:\r?\n|;\s*|[.!?]\s+|,\s+(?=(?:thêm|sửa|tạo|xóa|đổi|kiểm tra|giữ nguyên|không (?:đổi|sửa|làm|thay)|khôi phục|keep|preserve|add|fix|remove)\s)|\s+(?:và|and)\s+(?=(?:thêm|sửa|tạo|xóa|đổi|kiểm tra|giữ nguyên|không (?:đổi|sửa|làm|thay)|khôi phục|keep|preserve|add|fix|remove)\s))/i)
 const parts=[...new Set(lines.map(s=>s.trim()).filter(s=>s&&!s.endsWith(':')))]
 return parts.length?parts:[text.trim()]
}
const isTestPath=path=>/(^|\/)(__tests__\/|tests?\/|test_|[^/]+\.(test|spec)\.|[^/]+(?:Test|Tests)\.(?:java|cs)$|[^/]+_test\.)/i.test(path)
function evidenceLine(raw){
 const value=raw.slice(1).trim()
 const dependency=/^(?:import\b|from\s+\S+\s+import|export\s+[\s\S]*\s+from\s+|(?:const|let|var)\s+.*=\s*require\()/.test(value)
 const comment=/^(?:\/\/|#|\/\*|\*)/.test(value)
 const literals=new Set([...value.matchAll(/["'\x60]([^"'\x60]{1,120})["'\x60]/g)].flatMap(m=>words(m[1])))
 const calls=new Set([...value.matchAll(/([\w$]+)\s*\(/g)].map(m=>m[1].toLowerCase()))
 const declaration=/\b(?:function|def|class|interface|fn|func)\s+/.test(value)
 return {raw,added:raw[0]==='+',dependency,comment,literals,calls,declaration,terms:new Set(tokens(value))}
}
export function coverage(text,files=[],runs=[]){
 const evidence=files.map(({path,edits})=>{
   const lines=edits.flatMap(e=>(e.diff||'').split(/\r?\n/).filter(l=>/^[+-]/.test(l)&&!/^(\+\+\+|---) /.test(l))).slice(0,1500).map(evidenceLine)
   return {path,lines,name:new Set(tokens(path)),test:isTestPath(path)}
 })
 return requirements(text).map(request=>{
   if(/^(?:giữ nguyên\s|không (?:đổi|làm|thay)\s|keep\s|preserve\s|reply\b|respond\b|answer\b|trả lời\b|chỉ đọc\s|use only\b|no (?:git|shell|install)\b|do not\b|không (?:được |chạy |sửa |cài |dùng ))/i.test(request))
     return {request,manual:true,matches:[],linked:false}
   const command=/^(?:(?:please|hãy)\s+)?(?:(?:run|execute|chạy)\s+)?[`'"]?(node\s+--test|npm(?:\.cmd)?\s+(?:run\s+)?test|pytest|python(?:3|\.exe)?\s+-m\s+(?:unittest|pytest)|go test|cargo test|dotnet test)\b/i.exec(request)?.[1]
   if(command){
     const run=runs.filter(r=>r.test&&r.label?.toLowerCase()===command.toLowerCase().replace(/\s+/g,' ')).at(-1)
     return {request,command,run,matches:[],linked:!!run?.id}
   }
   const namedPaths=new Set(request.replaceAll('\\','/').toLowerCase().match(/[\w$@().-]+(?:\/[\w$@().-]+)*\.(?:[cm]?[jt]sx?|py|java|go|rs|cs|php|html?|css|json|sql|vue|svelte|cpp|hpp|c|h|fxml)\b/g)||[])
   const explicitImport=/\bimport\b/i.test(request)&&!/(?:call|gọi|replace|use|đổi|thay|rename|expect|assert)/i.test(request)
   const terms=[...new Set(tokens(request).filter(w=>w.length>1&&!ignored.has(w)))]
   const names=new Set((request.match(/[a-zA-Z_$][\w$]{2,}/g)||[]).map(s=>s.toLowerCase()))
   const wantTest=/\b(kiem thu|viet test|tests?|pytest|unit test)\b/.test(normalize(request))
   const remove=/\b(xoa|bo(?!\s+sung\b)|remove|delete)\b/.test(normalize(request))
   const matches=[]
   for(const {path,lines,name,test} of evidence){
     const named=[...namedPaths].some(p=>path.toLowerCase()===p||path.toLowerCase().endsWith('/'+p))
     if(namedPaths.size&&!named)continue
     let best=named?{path,score:1,test,kind:'Tên tệp',direct:false}:null
     for(const row of lines){
       const hits=terms.filter(w=>row.terms.has(w))
       const literal=hits.some(w=>row.literals.has(w)&&w.length>=3)
       const call=[...row.calls].some(fn=>names.has(fn))
       if(!literal&&!call&&(!hits.length||hits.length<Math.min(2,terms.length)&&!hits.some(w=>w.length>=5&&name.has(w))))continue
       const direct=row.added!==remove&&(explicitImport?row.dependency:!row.dependency)&&!row.comment&&(wantTest?test:!test)
       const kind=row.dependency?'Khai báo phụ thuộc':row.comment?'Chú thích':!row.added?'Dòng đã xóa':test?'Mã kiểm thử':call&&!row.declaration?'Lời gọi':'Mã triển khai'
       const definition=row.declaration&&call&&/\b(function|ham|declare|export|define)\b/.test(normalize(request))
       const score=(direct?1000:0)+(row.dependency||row.comment?0:100)+(row.added!==remove?40:0)+(test===wantTest?20:0)+(definition?30:call&&!row.declaration?12:0)+(literal?10:0)+Math.min(9,hits.length)
       if(!best||score>best.score)best={path,score,test,kind,direct,line:row.raw.slice(0,220),hits}
     }
     if(best)matches.push(best)
   }
   matches.sort((a,b)=>b.score-a.score)
   return {request,matches,wantTest,linked:!!matches[0]?.direct}
 })
}

export function layoutIssues(before,after){
 const issues=[]
 const old=new Map(before.map(b=>[b.id,b]))
 for(const [i,b] of after.entries()){
   const a=old.get(b.id)
   if(b.clipped&&!a?.clipped)issues.push([b,'Có thể bị cắt chữ'])
   if(b.offscreen&&!a?.offscreen)issues.push([b,'Tràn khỏi khung'])
   if(a&&b.control&&Math.max(Math.abs(a.x-b.x),Math.abs(a.y-b.y))>5)issues.push([b,'Nút đổi vị trí'])
   const overlap=(x,y)=>x&&y&&Math.min(x.right,y.right)-Math.max(x.x,y.x)>2&&Math.min(x.bottom,y.bottom)-Math.max(x.y,y.y)>2
   if(b.control&&after.slice(0,i).some(c=>c.control&&overlap(b,c)&&!overlap(a,old.get(c.id))))issues.push([b,'Nút chồng lên nhau'])
 }
 return issues
}
export function pixelChanges(a,b,w,h){
 let count=0
 const tiles=new Set()
 for(let i=0;i<w*h;i++){
   const j=i*4
   if(Math.max(...[0,1,2,3].map(k=>Math.abs(a[j+k]-b[j+k])))<24)continue
   count++
   tiles.add(Math.floor(i%w/16)+Math.floor(i/w/16)*Math.ceil(w/16))
 }
 return {count,tiles}
}

import {compareRows} from './explore.mjs'

const advice={
 login:['Đăng nhập có thể mở sai trang hoặc giữ phiên cũ sau khi thông tin bị từ chối.',
  'Dùng tài khoản thử. Nhập sai rồi nhập đúng mật khẩu, kiểm tra thông báo và trang được mở sau mỗi lần.'],
 deposit:['Số dư và lịch sử giao dịch có thể lệch nếu một yêu cầu được ghi hai lần.',
  'Trong môi trường thử, nạp một khoản giả lập. Kiểm tra số dư và lịch sử sau khi tải lại, rồi thử số tiền bằng 0.'],
 cart:['Số lượng trong giỏ có thể không khớp với tổng tiền hiển thị.',
  'Thêm cùng sản phẩm hai lần, giảm số lượng rồi tải lại. Đối chiếu số lượng và tổng tiền.'],
 search:['Kết quả tìm kiếm có thể còn dữ liệu của lần tìm trước.',
  'Tìm một mục có sẵn rồi nhập từ không khớp. Kiểm tra danh sách trống và thử xóa bộ lọc.'],
 session:['Phiên đăng nhập có thể còn hiệu lực nếu token vẫn được lưu.',
  'Đăng xuất bằng tài khoản thử, tải lại rồi mở lại trang riêng tư. Kiểm tra token và quyền truy cập.'],
 logout:['Khi đăng xuất gặp lỗi, các bước phía sau có thể bị bỏ qua.',
  'Thử đăng xuất khi có mạng và khi mất mạng. So sánh thông báo, trạng thái phiên và màn hình đích.'],
 route:['Đường dẫn đích quyết định màn hình người dùng thấy tiếp theo.',
  'Thực hiện thao tác, kiểm tra màn hình đích rồi bấm Quay lại và tải lại trang.'],
 request:['Màn hình gọi API có thể chờ mãi hoặc hiện dữ liệu cũ khi yêu cầu lỗi.',
  'Thử với phản hồi thành công và lỗi trên môi trường thử. Kiểm tra dữ liệu, thông báo và trạng thái chờ.'],
 write:['Thay đổi cách ghi có thể khiến dữ liệu hiển thị khác sau khi tải lại.',
  'Dùng dữ liệu thử, lưu một lần rồi mở lại. Kiểm tra giá trị và số bản ghi.'],
 guard:['Điều kiện quyết định trường hợp nào được xử lý.',
  'Thử một đầu vào thỏa điều kiện và một đầu vào không thỏa. Đối chiếu kết quả của cả hai nhánh.'],
 error:['Cách xử lý lỗi có thể ảnh hưởng việc thử lại.',
  'Tạo lỗi trên dữ liệu thử, kiểm tra thông báo rồi thử lại với dữ liệu hợp lệ.']
}

// Only describe simple statements. Keep ambiguous expressions available as source.
function action(row,codeFile){
 if(!row)return null
 const raw=row.code.trim()
 const plain={label:raw||'Dòng trống',row}
 if(!codeFile||raw.length>320||/;\s*\S/.test(raw))return plain
 const s=raw.replace(/^(?:return\s+)?(?:await\s+)?/,'')
 const step=(label,key)=>({label,key,row})
 if(/^(?:(?:window\.)?(?:localStorage|sessionStorage)\.removeItem\(\s*['"](?:access[_-]?token|refresh[_-]?token|auth[_-]?token|token)['"]\s*\)|(?:\w+\.)*(?:clear|remove|delete)(?:Access|Auth|Refresh)?Token\(\s*\))\s*;?$/i.test(s))
   return step('Xóa token đăng nhập','session')
 const nav=/^(?:(?:(?:router|history)\.(?:push|replace)|navigate|redirect|(?:window\.)?location\.(?:assign|replace))\(\s*|(?:window\.)?location(?:\.href)?\s*=\s*)['"]([^'"]+)['"]/.exec(s)
 if(nav)return step(/^\/?(?:login|sign-in|signin)\/?$/i.test(nav[1])?'Chuyển về đăng nhập':'Chuyển đến '+nav[1],'route')
 const call=/^(?:(?:const|let|var)\s+\w+\s*=\s*(?:await\s+)?)?([\w.]+)\s*\(/.exec(s)?.[1]
 if(/^(?:fetch|(?:api|axios|http|client|requests)\.(?:get|post|put|patch|delete))$/i.test(call)){
   const url=s.match(/\(\s*['"]([^'"]+)['"]/)?.[1]?.split(/[?#]/)[0]
   if(url&&/\/(logout|sign-out|signout)\/?$/i.test(url))return step('Gọi API đăng xuất','logout')
   return step('Gửi yêu cầu'+(url?' đến '+url:''),'request')
 }
 if(/^(?:(?:auth|api|authService)\.)?(?:login|signIn)$/i.test(call))return step('Gọi chức năng đăng nhập','login')
 if(/^(?:(?:wallet|walletService|api)\.)?(?:deposit|depositMoney|topUpWallet)$/i.test(call))return step('Yêu cầu nạp tiền','deposit')
 if(/^(?:\w+\.)?addToCart$/i.test(call))return step('Thêm vào giỏ hàng','cart')
 if(/^(?:\w+\.)?removeFromCart$/i.test(call))return step('Bỏ khỏi giỏ hàng','cart')
 if(/^(?:\w+\.)?search(?:Products|Students|Users|Items)$/i.test(call))return step('Tìm kiếm trong danh sách','search')
 if(/^(?:auth|api|authService)?\.?(?:logout|signOut)$/i.test(call))return step('Gọi chức năng đăng xuất','logout')
 if(/^(?:db|repository|repo|dao|\w+(?:Repository|Repo|Dao))\.(?:save|insert|update|create|delete)$/i.test(call))return step(/\.delete$/i.test(call)?'Yêu cầu xóa dữ liệu':'Yêu cầu ghi dữ liệu','write')
 if(/^if\b/.test(s))return step('Kiểm tra điều kiện','guard')
 if(/^\}?\s*(?:catch|except)\b/.test(s))return step('Xử lý lỗi','error')
 return plain
}

// A run can contain several edits to the same file. Keep each patch separate.
export function historySections(items,run,prefix=''){
 const files=[]
 for(const e of items){
   if(e.run!==run||e.runtime||e.outside||e.ambiguous||e.failed||!e.diff||typeof e.diff!=='string')continue
   if(!e.action&&!e.saved&&!e.confirmedFiles?.includes(e.file))continue
   if(!e.file||e.patchFiles?.length>1)continue
   const path=e.action&&prefix&&!e.file.startsWith(prefix)?prefix+e.file:e.file
   files.push({path,edits:[{diff:e.diff,truncated:e.truncated,source:'CodeBranch'}]})
 }
 return behaviorSections(files)
}

export function behaviorSections(files){
 const sections=[]
 for(const {path,edits} of files){
   const test=isTestPath(path.replaceAll('\\','/'))
   const codeFile=!test&&/\.(?:[cm]?[jt]sx?|java|py|cs|php|vue|svelte)$/i.test(path)
   edits.forEach((edit,i)=>{
     let rows=[]
     function flush(){
       const changed=rows.filter(r=>r.kind!=='same')
       if(!changed.length)return
       const keys=new Set(changed.flatMap(r=>[r.left?.key,r.right?.key]).filter(Boolean))
       if(keys.has('session')&&rows.some(r=>r.right?.key==='logout'))keys.add('logout')
       sections.push({path,edit:i+1,observed:edit.source==='CodeBranch',partial:edit.truncated,
         focus:rows.findIndex(r=>r.kind!=="same"&&(r.left?.key||r.right?.key)),rows,test,known:keys.size>0,tips:Array.from(keys,k=>advice[k])})
     }
     for(const [a,b] of compareRows(edit.diff||'').pairs){
       if(a?.kind==='gap'){flush();rows=[];continue}
       if(a===b&&!a.code.trim())continue
       rows.push({left:action(a,codeFile),right:action(b,codeFile),
         kind:a===b?'same':!a?'add':!b?'remove':'edit'})
     }
     flush()
   })
 }
 return sections.sort((a,b)=>Number(b.known)-Number(a.known))
}

// Keep every edit isolated. A page centers on one changed line and shows
// neighboring lines from that hunk only, even when a file was saved twice.
export function changePages(files){
 const pages=[]
 for(const part of behaviorSections(files)){
   const stops=[]
   part.rows.forEach((r,i)=>{
     if(r.kind!=='same'&&(r.left?.key||r.right?.key||!stops.length||i-stops.at(-1)>3))stops.push(i)
   })
   for(const at of stops){
     const row=part.rows[at]
     const step=row.right||row.left
     const start=Math.max(0,at-2)
     const keys=new Set([row.left?.key,row.right?.key].filter(Boolean))
     if(keys.has('session')&&part.rows.slice(0,at).some(r=>r.right?.key==='logout'))keys.add('logout')
     pages.push({part,at,step,start,rows:part.rows.slice(start,at+4),tips:Array.from(keys,k=>advice[k]),
       known:!!(row.right?.key||row.left?.key)})
   }
 }
 return pages.sort((a,b)=>Number(b.known)-Number(a.known))
}
