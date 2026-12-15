import {taskItems,explainActivity} from './activity.mjs'
export const flowKey=f=>[f.file,f.api.file,f.fn,f.endpoint].join('|')
export function locateWork(flows,items,focus,prefix='',now=Date.now()){
 const work=[]
 if(focus?.task&&focus.run&&!focus.ambiguous&&!focus.runtime){
   const scope=taskItems(items,focus)
   const ended=scope.some(e=>['task_complete','turn_aborted'].includes(e.lifecycle))
   for(const e of scope){
     if(e.lifecycle||e.outside||e.ambiguous||e.staticOnly)continue
     const file=e.file?.replaceAll('\\','/')
     const paths=new Set([file&&e.action&&prefix&&!file.startsWith(prefix)?prefix+file:file,...(e.patchFiles||[])])
     for(const path of paths){
       if(!path)continue
       const time=typeof e.time==='number'?e.time*1000:Date.parse(e.time)
       const active=!ended&&e.state==='Đã gọi'&&now-time>=0&&now-time<120000&&!e.failed&&e.exit==null&&!e.action
       const verb=e.failed||e.exit>0?'Lỗi':e.action?'Đã lưu':/Đọc tệp|Xem mã nguồn/.test(e.label)?(active?'Đang đọc':'Yêu cầu đọc'):e.patchFiles?.length||/sửa|ghi tệp/i.test(e.label)?(active?'Đang yêu cầu sửa':'Yêu cầu sửa'):explainActivity(e,now).status
       work.push({path,e,active,verb})
     }
   }
 }
 const matches=flows.map(f=>{
   const paths=new Set([f.file,f.api.file,...f.edges.map(l=>l.target)])
   return work.filter(w=>paths.has(w.path)&&(!w.e.action||w.e.fileVersion&&w.e.fileVersion===f.hashes[w.path]))
 })
 const first=work.find(w=>matches.some(m=>m.includes(w)))
 const candidates=first?matches.flatMap((m,i)=>m.includes(first)?[i]:[]):[]
 return {work,matches,candidates}
}
