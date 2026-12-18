// Bound work on long lines. Match whole identifiers and keep whitespace intact.
export function wordDiff(left='',right=''){
 const split=s=>s.match(/[\p{L}\p{M}\p{N}_$]+|\s+|[^\s]/gu)||[]
 const a=split(left),b=split(right)
 if(a.length>400||b.length>400)return [[[left,true]],[[right,true]]]
 const matrix=Array.from({length:a.length+1},()=>new Uint16Array(b.length+1))
 for(let i=a.length-1;i>=0;i--)for(let j=b.length-1;j>=0;j--)
   matrix[i][j]=a[i]===b[j]?1+matrix[i+1][j+1]:Math.max(matrix[i+1][j],matrix[i][j+1])
 const before=[],after=[]
 let i=0,j=0
 while(i<a.length||j<b.length){
   if(a[i]===b[j]){before.push([a[i++],false]);after.push([b[j++],false])}
   else if(j===b.length||i<a.length&&matrix[i+1][j]>=matrix[i][j+1])before.push([a[i++],true])
   else after.push([b[j++],true])
 }
 return [before,after]
}
export const eventStamp=e=>typeof e.time==='number'?e.time*1000:Date.parse(e.time)
export function chronological(items){
 const timed=[],unknown=[]
 for(const e of items)(Number.isFinite(eventStamp(e))?timed:unknown).push(e)
 return timed.sort((a,b)=>eventStamp(a)-eventStamp(b)).concat(unknown)
}
export const broken=e=>!!e.failed||Number.isInteger(e.exit)&&e.exit!==0
