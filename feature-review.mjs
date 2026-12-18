import {parseDiff} from './activity.mjs'
import {behaviorSections} from './review-tools.mjs'

const domains={
 promotion:'Chuyển khối học sinh',materials:'Tài liệu giảng dạy',material:'Tài liệu giảng dạy',
 classes:'Lớp học',students:'Học sinh',teacher:'Giáo viên',exams:'Bài kiểm tra',
 attendance:'Điểm danh',dashboard:'Trang tổng quan',sessions:'Buổi học',schedule:'Lịch học',
 auth:'Đăng nhập và phân quyền',login:'Đăng nhập',logout:'Đăng xuất',wallet:'Ví tiền',
 orders:'Đơn hàng',payments:'Thanh toán',cart:'Giỏ hàng',notifications:'Thông báo'
}
const common=/^(?:src|app|pages?|components?|services?|features?|modules?|backend|frontend|api|routes?|models?|utils|teacher|student|shared|lib|views?|files)$/i
function area(file){
 if(['Kiểm thử','Tài liệu','Cấu hình','Cơ sở dữ liệu'].includes(file.kind))return file.kind
 const parts=file.path.split('/'),base=parts.pop().split('.')[0]
 const tokens=[...parts,base].flatMap(p=>p.replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase().split(/[ _-]+/)).reverse()
 const known=tokens.find(k=>!common.test(k)&&Object.hasOwn(domains,k))
 if(known)return domains[known]
 const folder=parts.reverse().find(p=>!common.test(p))
 return folder?'Thư mục '+folder:file.kind
}

const verbs={preview:'Xem trước',promote:'Chuyển khối',upload:'Tải lên',download:'Tải xuống',
 delete:'Xóa',create:'Tạo mới',update:'Cập nhật',list:'Xem danh sách',save:'Lưu',get:'Lấy thông tin',
 search:'Tìm kiếm',open:'Mở',login:'Đăng nhập',logout:'Đăng xuất',register:'Đăng ký',validate:'Kiểm tra dữ liệu'}
export function describe(line){
 const message=/^raise\s+\w+\(\s*f?["']([^"']{4,160})["']/.exec(line)
 if(message)return ['warning','Thông báo trong mã',message[1]]
 const increment=/^[\w.]+\.grade\s*\+=\s*(\d+)$/.exec(line)
 if(increment)return ['grade','Thay đổi khối lớp','Tăng '+increment[1]+' khối khi đủ điều kiện']
 const suffix=/^return\s+\w+\([^()]*\)\s*\+\s*["']([^"']{1,32})["']/.exec(line)
 if(suffix)return ['format','Định dạng kết quả','Thêm “'+suffix[1]+'” sau kết quả']
 const def=/^(?:export\s+)?(?:async\s+)?(?:def|function)\s+([\w$]+)/.exec(line)
 if(!def)return
 const name=def[1].replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase().split(/[ _]+/)[0]
 if(Object.hasOwn(verbs,name))return ['action','Thao tác trong mã',verbs[name]]
}

function extract(file){
 const steps=[]
 for(const [edit,e] of file.event.edits.entries()){
   if(e.unsupported)continue
   const rows=parseDiff(e.diff||'')
   let block=0
   const hits=[]
   for(const [at,row] of rows.entries()){
     if(!['add','remove'].includes(row.kind)){block++;continue}
     const info=describe(row.code.trim())
     if(!info)continue
     const [key,title,text]=info
     const old=hits.at(-1)
     if(row.kind==='add'&&old?.before&&!old.after&&old.key===key&&old.at===at-1&&old.block===block){
       old.after=text
       old.end=at
     }else hits.push({file,edit,at,key,title,block,[row.kind==='add'?'after':'before']:text})
   }
   if(rows.length&&/\.[cm]?[jt]sx?$/i.test(file.path)){
     const sections=behaviorSections([{path:file.path,edits:[e]}])
     for(const part of sections){
       for(const r of part.rows){
         if(r.kind==='same'||!(r.left?.key||r.right?.key))continue
         const anchor=(r.right||r.left).row
         const at=rows.findIndex(x=>x.kind===anchor.kind&&x.before===anchor.before&&x.after===anchor.after)
         if(hits.some(hit=>hit.at===at||hit.end===at))continue
         hits.push({file,edit,at,title:'Thao tác trong mã',before:r.left?.key?r.left.label:undefined,after:r.right?.key?r.right.label:undefined,tip:part.tips[0]})
       }
     }
   }
   steps.push(...hits)
 }
 return steps
}

export function featureGroups(files){
 const groups=new Map()
 for(const file of files){
   if(file.status!=='Đã lưu'||!file.event.edits?.length||file.event.outside||file.event.ambiguous)continue
   const title=area(file)
   if(!groups.has(title))groups.set(title,{title,files:[],steps:[],missing:0})
   const group=groups.get(title)
   group.files.push(file)
   if(file.event.edits.some(e=>!e.diff||e.truncated||e.unsupported))group.missing++
   if(!['Kiểm thử','Tài liệu','Cấu hình','Cơ sở dữ liệu','Kiểu dáng'].includes(file.kind))
     group.steps.push(...extract(file))
 }
 for(const g of groups.values()){
   // Put distinct operations before repetitions from other layers.
   const seen=new Set()
   for(const step of g.steps){
     const key=JSON.stringify([step.key,step.before,step.after])
     step.repeat=seen.has(key)
     seen.add(key)
   }
   g.steps.sort((a,b)=>Number(a.repeat)-Number(b.repeat)||rank(a)-rank(b))
   const actions=[...new Set(g.steps.filter(s=>s.key==='action'&&s.after).map(s=>s.after))]
   const lead=g.steps.find(s=>['grade','format'].includes(s.key)&&s.after)
   g.summary=lead?.after||actions.slice(0,3).join(' · ')||g.steps.find(s=>s.key!=='warning'&&s.after)?.after
   g.checks=g.steps.filter(s=>s.key==='warning').length
 }
 return [...groups.values()].sort((a,b)=>Number(!!b.steps.length)-Number(!!a.steps.length)||b.missing-a.missing||b.checks-a.checks||b.files.length-a.files.length)
}
function rank(step){
 if(step.key==='action'&&['Tải lên','Tải xuống','Xem trước','Chuyển khối','Đăng nhập','Đăng xuất'].includes(step.after))return 1
 return ({grade:0,format:0,warning:2,action:4})[step.key]??3
}
