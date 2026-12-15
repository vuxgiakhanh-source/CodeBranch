// Opt-in function wrapper for Node.js. Set CODEBRANCH_TRACE to a new local file.
const fs=require('node:fs')
const path=require('node:path')
const {fileURLToPath}=require('node:url')
const {AsyncLocalStorage}=require('node:async_hooks')
const context=new AsyncLocalStorage()
const output=process.env.CODEBRANCH_TRACE
let order=0
function safe(key,val){
 if(/pass|pwd|secret|token|auth|key|cookie|credential|session|phone|email|pin|otp|card|account|ssn|cvv/i.test(key))return null
 if(typeof val==='boolean'||typeof val==='number'&&Number.isFinite(val)&&Math.abs(val)<1e9)return val
 return null
}
function record(entry){
 try{fs.appendFileSync(output,JSON.stringify(entry)+'\n',{mode:0o600})}
 catch(err){if(order===1)console.warn('CodeBranch',err.code)}
}
function trace(file,fn,names=[],line=0){
 if(!output)return fn
 const filename=String(file).startsWith('file:')?fileURLToPath(file):path.resolve(file)
 return function(...args){
   if(order>=500)return Reflect.apply(fn,this,args)
   const id=++order,start=performance.now()
   const parent=context.getStore()
   const call={id,parent:parent?.id,file:filename,line,name:fn.name||'anonymous',time:Date.now(),
     args:args.map((value,i)=>({name:names[i]||'arg'+(i+1),value:names[i]?safe(names[i],value):null}))}
   record(call)
   function done(value,failed=false){
     record({id,elapsed:performance.now()-start,failed,result:safe(call.name,value)})
   }
   return context.run(call,()=>{
     try{
       const value=Reflect.apply(fn,this,args)
       if(value instanceof Promise)value.then(v=>done(v),()=>done(null,true))
       else done(value)
       return value
     }catch(err){done(null,true);throw err}
   })
 }
}
module.exports={trace}
