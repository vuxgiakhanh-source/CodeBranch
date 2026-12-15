import {parseDiff} from './activity.mjs'

export function compareRows(diff){
 const rows=parseDiff(diff),pairs=[]
 for(let i=0;i<rows.length;){
   const row=rows[i]
   if(row.kind==='context'||row.kind==='gap'){
     pairs.push([row,row]);i++;continue
   }
   const minus=[],plus=[]
   while(rows[i]?.kind==='remove')minus.push(rows[i++])
   while(rows[i]?.kind==='add')plus.push(rows[i++])
   for(let j=0;j<Math.max(minus.length,plus.length);j++)pairs.push([minus[j],plus[j]])
 }
 return {rows,pairs,added:rows.filter(r=>r.kind==='add').length,removed:rows.filter(r=>r.kind==='remove').length}
}

export function graphData(index,prefix,events,observed){
 const nodes=new Map(),edges=[]
 const rows=index.rows
 const byPath=new Map()
 rows.forEach(([path,name,line,_,owner],i)=>{
   const file=prefix+path
   const key=file+'#'+name
   if(!byPath.has(key))byPath.set(key,[])
   byPath.get(key).push(i)
   if(!observed)nodes.set(i,{id:i,file,name,line,owner,event:{file,fn:name,line,owner,staticOnly:true},...index.structure?.[i]})
 })
 function resolve(e){
   const file=e.action&&!e.file?.startsWith(prefix)?prefix+e.file:e.file
   const candidates=(byPath.get(file+'#'+(e.fn||e.name))||[]).filter(i=>
     (!e.line||rows[i][2]===e.line)&&(!e.owner||rows[i][4]===e.owner))
   return candidates.length===1?candidates[0]:null
 }
 if(observed){
   for(const e of events.filter(e=>e.runtime)){
     const i=resolve(e)
     nodes.set(e.id,{id:e.id,event:e,file:e.file,name:e.fn,line:e.line,owner:rows[i]?.[4],...index.structure?.[i]})
   }
   for(const n of nodes.values())if(nodes.has(n.event.parentCall))edges.push([n.event.parentCall,n.id])
 }else{
   for(const [a,b] of index.calls)if(nodes.has(a)&&nodes.has(b))edges.push([a,b])
   for(const e of events){
     if(!e.action||e.ambiguous)continue
     const n=nodes.get(resolve(e))
     if(n&&!n.changed){n.changed=true;n.event=e}
   }
 }
 return {nodes,edges,resolve:e=>observed?e.id:resolve(e)}
}

export function dependents(graph,id){
 const reverse=new Map(),seen=new Map([[id,0]])
 for(const [a,b] of graph.edges){
   if(!reverse.has(b))reverse.set(b,new Set())
   reverse.get(b).add(a)
 }
 for(const [node,depth] of seen){
   for(const a of reverse.get(node)||[])if(!seen.has(a))seen.set(a,depth+1)
 }
 seen.delete(id)
 return [...seen].map(([key,depth])=>({...graph.nodes.get(key),depth}))
}

export function groupGraph(graph,level){
 const groups=new Map(),lookup=new Map()
 for(const n of graph.nodes.values()){
   const parts=n.file.split('/'),file=parts.pop()
   const folder=parts.join('/')||'.'
   const key=[parts[0]||'.',folder,n.file,n.file+'#'+(n.owner||''),n.id][level]
   const name=[parts[0]||'Thư mục gốc',parts.at(-1)||'Thư mục gốc',file,n.owner||file,n.name+'()'][level]
   if(!groups.has(key))groups.set(key,{key,name,members:[],before:new Set(),after:new Set()})
   const g=groups.get(key)
   g.members.push(n)
   if(n.changed)g.changed=true
   lookup.set(n.id,g)
 }
 for(const [a,b] of graph.edges){
   const left=lookup.get(a),right=lookup.get(b)
   if(left&&right&&left!==right){left.after.add(right);right.before.add(left)}
 }
 return {groups,lookup}
}
