import {describe} from './feature-review.mjs'
import {behaviorSections,historySections} from './review-tools.mjs'

function explain(cell,path){
 if(!cell)return null
 const code=cell.row.code.trim()
 const base=path.split(/[\\/]/).pop()
 const show=(title,detail,rank=1)=>({title,detail,rank,code:cell.row.code})
 if(/\.(md|txt|rst)$/i.test(base))return show('Tài liệu',code.replace(/[*#]/g,'').replace(/^[- ]+/,'').replace(/^(.{1,105})\s.+$/,'$1…'),5)
 if(/\.(css|scss|less)$/i.test(base)){
   const rule=code.match(/^([\w-]+)\s*:\s*(.+?)\s*;?$/)
   const size=code.match(/font-size:\s*([^;}]+)/)
   if(size)return show('Cỡ chữ'+(/\bh1\b/.test(code)?' tiêu đề':''),size[1],3)
   return show('Kiểu dáng',rule?rule[1]+' · '+rule[2]:code,3)
 }
 if(cell.key)return show(cell.label,base)
 if(/\.(?:[jt]sx?|html?|vue|svelte|fxml)$/i.test(base)){
   const tag=code.match(/^<([\w.:-]+)\b/)?.[1]
   if(tag){
     const title=code.match(/\s(?:title|label|placeholder|aria-label|text)=["']([^"']+)["']/)?.[1]||
       code.match(/\stitle=\{[^{}]+\?[^{}]+:\s*["']([^"']+)["']\s*\}/)?.[1]||
       code.match(/^[^{}>]+>\s*([^<>{}]{2,70})\s*</)?.[1]
     const label=/Banner$/.test(tag)?'Banner':({p:'Mô tả',span:'Văn bản',h1:'Tiêu đề',h2:'Tiêu đề',button:'Nút',input:'Ô nhập',select:'Danh sách chọn',a:'Liên kết',img:'Hình ảnh'})[tag]||tag
     const heading=label+(title?' · '+title:'')
     if(/\scompact=\{!preview\}/.test(code))return show(heading,'Thu gọn ngoài chế độ xem trước',0)
     if(/\scompact=\{(?!true\}|false\})/.test(code))return show(heading,'Thu gọn theo điều kiện trong mã',0)
     if(/\scompact(?:\s|\/?>|=\{true\})/.test(code))return show(heading,'Bật chế độ thu gọn',0)
     if(/\scompact=\{false\}/.test(code))return show(heading,'Tắt chế độ thu gọn',0)
     if(/\sdisabled(?:\s|\/?>|=\{true\})/.test(code))return show(heading,'Đang bị vô hiệu hóa',0)
     const icon=code.match(/\sicon=\{<([\w]+)\s*\/?>\}/)?.[1]
     const symbol=({Calculator:'máy tính',House:'ngôi nhà',Trophy:'cúp',ClipboardCheck:'bảng kiểm'})[icon]||icon
     return show(heading,icon?'Biểu tượng '+symbol:base,title?0:2)
   }
 }
 const known=describe(code)
 if(known)return show(known[1],known[2])
 return show(base,code.slice(0,110)||'Dòng trống',4)
}

export function comparisonRows(files,history){
 const parts=files?.length?behaviorSections(files):history?historySections(history.items,history.id,history.prefix):[]
 const rows=[]
 for(const part of parts){
   for(const r of part.rows){
     if(r.kind==='same')continue
     const left=explain(r.left,part.path),right=explain(r.right,part.path)
     const tag=s=>s?.code.trim().match(/^<([\w.:-]+)\b/)?.[1]
     if(left&&right&&tag(left)&&tag(left)===tag(right)){
       for(const [a,b] of [[left,right],[right,left]]){
         if(/^(Bật chế độ thu gọn|Thu gọn )/.test(a.detail)&&!/\bcompact\b|\.\.\./.test(b.code)&&/>\s*$/.test(b.code)){
           b.detail='Bỏ tùy chọn thu gọn'+(b.detail.startsWith('Biểu tượng')?' · '+b.detail.toLowerCase():'')
           b.rank=0
         }
       }
     }
     if(!left&&right&&/^<\/[\w.]+>$/.test(right.code.trim())&&rows.at(-1)?.path===part.path&&rows.at(-1)?.edit===part.edit&&rows.at(-1).right&&rows.at(-1).part===part){
       rows.at(-1).right.code+='\n'+right.code
       continue
     }
     if(left&&right&&left.title===right.title&&left.detail===right.detail&&left.code!==right.code){
       const attrs=code=>new Map([...code.matchAll(/\s([\w:-]+)=(?:"([^"]*)"|'([^']*)'|\{([^{}]+)\})/g)].map(m=>[m[1],m[2]??m[3]??m[4]]))
       const a=attrs(left.code),b=attrs(right.code)
       const changed=[...a.keys()].filter(k=>b.has(k)&&a.get(k)!==b.get(k))
       for(const [cell,values] of [[left,a],[right,b]]){
         cell.detail=changed.length?changed.map(k=>k+' · '+values.get(k)).join(', '):cell.code.trim().slice(0,130)
       }
     }
     rows.push({part,left,right,path:part.path,edit:part.edit,kind:r.kind,partial:part.partial,observed:part.observed,
       rank:Math.min(left?.rank??9,right?.rank??9)})
   }
 }
 return rows.sort((a,b)=>a.rank-b.rank)
}
