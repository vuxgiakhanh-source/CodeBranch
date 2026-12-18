// Compare successful interactions only within one turn, session and scenario.
export function pairLabel(row){
 if(!row.comparison)return ''
 if(!row.sameData)return 'Chưa khớp dữ liệu thử'
 if(row.comparison==='unknown'&&(row.limits?.length||row.before?.limits?.length))return 'Chưa thể đối chiếu'
 return {stable:'Cả hai bản đều đạt',regression:'Trước đạt, sau lỗi',existing:'Cả hai bản cùng lỗi',
   recovered:'Trước lỗi, sau đạt',unknown:'Chưa đủ bước tương ứng'}[row.comparison]
}

const categories=[
 ['regression','Lỗi mới','bad'],['existing','Lỗi có sẵn','old'],['unknown','Chưa rõ','warn'],
 ['recovered','Đạt lại','good'],['stable','Cả hai đạt','good']
]
export function pairGroups(rows){
 if(!rows.some(row=>row.comparison))return []
 return categories.map(([id,label,tone])=>({id,label,tone,
   count:rows.filter(row=>(row.comparison||'unknown')===id).length})).filter(g=>g.count)
}

export function pairDetail(row){
 const old=row.before
 if(!old)return ''
 if(!row.sameData)return 'Chưa khớp dữ liệu thử'
 if(old.limits.length&&old.limits[0]===row.limits[0])return 'Cả hai bản · '+old.limits[0]
 if(old.limits.length)return 'Bản trước · '+old.limits[0]
 if(row.limits.length)return 'Bản sau · '+row.limits[0]
 if(row.comparison==='unknown')return old.issues.length&&row.issues.length?
   'Hai bản có lỗi hoặc bước thử khác nhau':'Không đủ bước tương ứng để so sánh'
 const failed=row.comparison==='recovered'?old:row
 const index=failed.steps?.findIndex(s=>s.state==='error')??-1
 if(index>=0){
   const step='Bước '+(index+1)+' · '+failed.steps[index].label
   if(row.comparison!=='recovered')return step
   return step+' · Trước '+(old.issues[0]==='Tràn ngang'?'tràn ngang '+old.overflow+' px':old.issues[0])
 }
 if(failed.issues.includes('Tràn ngang'))return 'Tràn ngang · Trước '+(old.overflow||0)+' px → Sau '+(row.overflow||0)+' px'
 return failed.issues[0]||''
}

export function compareTrial(rows,prior){
 return rows.map((row,i)=>{
   const last=prior?.[i]
   if(!last?.ok||last.path!==row.path||last.width!==row.width)return row
   const steps=row.steps||[]
   const failed=steps.find(step=>step.related&&step.state==='error')
   const previous=last.passed||[]
   const missing=previous.find(label=>!steps.some(step=>step.related&&step.label===label))
   const limits=missing&&!row.issues.length&&!row.limits.length?
     ['Thiếu thao tác từng đạt · '+missing]:row.limits
   return {...row,limits,newIssue:!limits.length&&row.issues.length>0&&(!failed||previous.includes(failed.label))}
 })
}

export function trialBaseline(rows){
 return rows.map(row=>({
   path:row.path,width:row.width,ok:!row.limits.length&&!row.issues.length,image:row.image,
   passed:(row.steps||[]).filter(s=>s.related&&s.state==='ok').map(s=>s.label)
 }))
}
