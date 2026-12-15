const Parser=require('web-tree-sitter')
const path=require('node:path')
const {execFileSync}=require('node:child_process')
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','ignore'],timeout:4000,maxBuffer:3000000})
const field=(n,k)=>n?.childForFieldName(k)
const nodes=(n,type)=>n?.descendantsOfType(type)||[]
const line=n=>n.startPosition.row+1
const ref=(file,n)=>({file,line:line(n),code:n.text.slice(0,600)})
const name=n=>field(n,'name')?.text
function callsIn(file,node){
 const declarations=new Map(nodes(node,'function_declaration').map(fn=>[name(fn),fn]))
 const calls=[]
 for(const call of nodes(node,'call_expression')){
   const callee=field(call,'function')?.text.replace(/^await\s+/,'')
   if(!callee||callee.length>100)continue
   const args=field(call,'arguments')
   const target=declarations.get(callee)
   const values=(args?.namedChildren||[]).filter(arg=>arg.type!=='comment').map(arg=>{
     if(arg.type==='arrow_function'||arg.type==='function_expression')return 'hàm callback'
     return arg.text.length>72?arg.text.slice(0,71)+'…':arg.text
   })
   calls.push({...ref(file,call),callee,args:values,definition:target&&line(target)})
   if(calls.length===20)break
 }
 return calls
}
function propsAt(file,tag){
 return tag.namedChildren.filter(n=>n.type==='jsx_attribute').map(attr=>({
   ...ref(file,attr),parameter:attr.namedChildren[0].text,value:attr.namedChildren[1]?.text||'true'
 }))
}
const inspect=(file,node)=>({...ref(file,node),calls:callsIn(file,node)})

async function main(){
 await Parser.init()
 const parsers={}
 for(const [ext,lang] of Object.entries({tsx:'tsx',ts:'typescript',jsx:'javascript',js:'javascript'})){
   const p=new Parser()
   p.setLanguage(await Parser.Language.load(path.join(__dirname,'node_modules/tree-sitter-wasms/out/tree-sitter-'+lang+'.wasm')))
   parsers[ext]=p
 }
 const fs=require('node:fs'),crypto=require('node:crypto')
 const baseDir=fs.realpathSync('.')
 const files=new Set(git('ls-files','-z','--cached','--others','--exclude-standard','--','*.tsx','*.jsx','*.ts','*.js').split('\0').filter(f=>f&&!/(node_modules|dist|vendor)\//.test(f)))
 const head=new Set(git('ls-tree','-r','--name-only','-z','HEAD').split('\0'))
 const cache=new Map(),hashes={}
 function parse(rev,file){
   if(!rev){
     if(!files.has(file))return
     if(cache.has(file))return cache.get(file)
     if(fs.realpathSync(file)!==path.resolve(baseDir,file)||fs.statSync(file).size>350000)return
   }
   const src=rev?git('show',rev+':'+file):fs.readFileSync(file,'utf8')
   if(src.length>350000)return
   const root=parsers[file.split('.').pop()].parse(src).rootNode
   if(root.hasError())return
   if(!rev){cache.set(file,root);hashes[file]=crypto.createHash('sha256').update(src).digest('hex')}
   return root
 }
 function links(file,service){
   const queue=[file,service],seen=new Set(),edges=[]
   while(queue.length&&seen.size<80){
     const parent=queue.shift()
     if(seen.has(parent))continue
     seen.add(parent)
     let tree
     try{tree=parse(null,parent)}catch{continue}
     for(const imp of nodes(tree,'import_statement')){
       const spec=field(imp,'source')?.text.slice(1,-1)
       if(!spec?.startsWith('.'))continue
       const base=path.posix.join(path.posix.dirname(parent),spec)
       const target=['','.ts','.tsx','.js','.jsx','/index.ts','/index.tsx','/index.js','/index.jsx'].map(x=>base+x).find(x=>files.has(x))
       if(!target||target===parent)continue
       edges.push({parent,target,line:line(imp),fresh:!head.has(target)})
       if(!seen.has(target))queue.push(target)
     }
   }
   return edges
 }
 function pageBranches(file,root,edges){
   const parts=[]
   for(const tag of nodes(root,'jsx_self_closing_element')){
     const component=name(tag)
     if(!component||!/^[A-Z]/.test(component))continue
     const attr=tag.namedChildren.find(n=>n.type==='jsx_attribute'&&field(n,'value')?.namedChildren[0]?.type==='identifier')||
       tag.namedChildren.find(n=>n.type==='jsx_attribute'&&n.namedChildren[1]?.namedChildren[0]?.type==='identifier')
     const input=attr?.namedChildren[1]?.namedChildren[0]?.text
     if(!input||!/^mock[A-Z]/.test(input))continue
     const sourceFor=id=>{
       const imp=nodes(root,'import_statement').find(n=>nodes(n,'import_specifier').some(v=>v.text===id))
       return imp&&edges.find(e=>e.parent===file&&e.line===line(imp))?.target
     }
     const target=sourceFor(component),source=sourceFor(input)
     if(!target||!source)continue
     const tree=cache.get(target),mock=cache.get(source)
     const declaration=nodes(mock,'variable_declarator').find(n=>name(n)===input)
     if(!declaration||!tree)continue
     const prop=attr.namedChildren[0].text
     const mapped=nodes(tree,'call_expression').find(n=>field(n,'function')?.text===prop+'.map')
     const fn=field(mapped,'arguments')?.namedChildren[0]
     const item=field(fn,'parameter')?.text||nodes(field(fn,'parameters'),'identifier')[0]?.text
     const owner=nodes(tree,'variable_declarator').find(n=>name(n)===component)||
       nodes(tree,'function_declaration').find(n=>name(n)===component)
     const definition=owner&&{file:target,line:line(owner),code:owner.text.split('\n')[0]}
     const fields=new Map()
     for(const member of nodes(owner||tree,'member_expression')){
       const obj=field(member,'object')?.text,key=field(member,'property')?.text
       if((obj===prop||item&&obj===item)&&key&&!['map','id','length'].includes(key)&&!fields.has(key))fields.set(key,ref(target,member))
     }
     parts.push({component,input,target,definition,props:propsAt(file,tag),calls:callsIn(target,owner),usage:ref(file,tag),source:{file:source,line:line(declaration),code:declaration.text.split('\n')[0]},fields:[...fields].map(([key,where])=>({key,where}))})
   }
   return parts
 }
 const results=[]
 for(const file of [...files].filter(f=>/\.[jt]sx$/.test(f)).sort((a,b)=>Number(/Page\./.test(b))-Number(/Page\./.test(a))).slice(0,55)){
   try{
    const root=parse(null,file)
    for(const tr of nodes(root,'try_statement')){
     const block=field(tr,'body'),handler=field(tr,'handler')
     const awaits=nodes(block,'await_expression')
     if(!handler||awaits.length!==1)continue
     const call=awaits[0].namedChildren[0],fn=field(call,'function')?.text
     if(!fn||!/^\w+\.\w+$/.test(fn))continue
     const [obj,method]=fn.split('.')
     const imp=nodes(root,'import_statement').find(n=>nodes(n,'import_specifier').some(v=>v.text===obj))
     const from=field(imp,'source')?.text.slice(1,-1)
     if(!from?.startsWith('.'))continue
     const base=path.posix.join(path.posix.dirname(file),from)
     if(base.startsWith('../'))continue
     let api,service
     for(const ext of ['.ts','.js','.tsx','.jsx']){
       service=base+ext
       try{api=parse(null,service);if(api)break}catch{}
     }
     const owner=nodes(api,'variable_declarator').find(n=>name(n)===obj)
     const fun=nodes(owner,'method_definition').find(n=>name(n)===method)
     const http=nodes(fun,'call_expression').find(n=>/\.(get|put|post|delete|patch)$/.test(field(n,'function')?.text))
     const url=field(http,'arguments')?.namedChildren[0]
     if(url?.type!=='string'||!url.text.slice(1,-1).startsWith('/'))continue
     const verb=field(http,'function').text.split('.').pop().toUpperCase()
     const endpoint=url.text.slice(1,-1).split('?')[0]
     const variable=name(awaits[0].parent)
     const setter=nodes(block,'call_expression').find(n=>variable&&field(n,'arguments')?.text==='('+variable+')'&&/^set[A-Z]/.test(field(n,'function')?.text))
     const state=nodes(root,'variable_declarator').find(n=>setter&&field(n,'name')?.type==='array_pattern'&&field(n,'name').namedChildren[1]?.text===field(setter,'function').text)
     const key=field(state,'name')?.namedChildren[0]?.text
     const display=nodes(root,'ternary_expression').find(n=>key&&field(n,'condition')?.text===key&&n.parent.type==='variable_declarator')
     const output=nodes(root,'jsx_attribute').find(n=>display&&name(display.parent)&&nodes(n,'identifier').some(v=>v.text===name(display.parent)))
     const alt=field(display,'alternative')
     const fallback=alt?.type==='string'?alt.text.slice(1,-1):null
     const errorSetter=nodes(handler,'call_expression').find(n=>field(n,'arguments')?.text==='(true)'&&/^set[A-Z]/.test(field(n,'function')?.text))
     const stateFor=setter=>nodes(root,'variable_declarator').find(n=>setter&&field(n,'name')?.type==='array_pattern'&&field(n,'name').namedChildren[1]?.text===setter)
     const flag=field(stateFor(field(errorSetter,'function')?.text),'name')?.namedChildren[0]?.text
     const errorView=nodes(root,'ternary_expression').find(n=>flag&&field(n,'condition')?.text===flag&&nodes(field(n,'consequence'),'jsx_element').length)
     const button=nodes(field(errorView,'consequence'),'jsx_element').find(n=>n.text.startsWith('<button')&&/Thử lại/i.test(n.text))
     const click=nodes(button,'jsx_attribute').find(n=>n.namedChildren[0]?.text==='onClick')
     const retryFn=nodes(root,'function_declaration').find(n=>click&&name(n)===nodes(click,'identifier')[0]?.text)
     const timeout=nodes(field(http,'arguments'),'pair').find(n=>field(n,'key')?.text==='timeout'&&field(n,'value')?.type==='number')
     const timeoutMs=Number(field(timeout,'value')?.text.replaceAll('_',''))||null
     const logs=field(handler,'body').namedChildren.filter(n=>n.type!=='comment')
     const onlyLog=logs.length===1&&/^console\.(error|warn|log)\(/.test(logs[0].text)
     const rev=git('log','-1','--format=%H','--',file).trim()
     const changed=!rev||!head.has(service)||!!git('status','--porcelain','--',file,service).trim()
     let before=null
     try{
       const old=rev&&parse(changed?'HEAD':rev+'^',file)
       const prior=nodes(old,'jsx_attribute').find(n=>output&&n.namedChildren[0]?.text===output.namedChildren[0]?.text&&field(n.parent,'name')?.text===field(output.parent,'name')?.text)
       if(prior&&prior.text!==output.text)before=ref(file,prior)
     }catch{}
     const loader=nodes(root,'function_declaration').reverse().find(n=>n.startIndex<tr.startIndex&&n.endIndex>=tr.endIndex)
     const effect=nodes(root,'call_expression').find(n=>field(n,'function')?.text==='useEffect'&&loader&&nodes(n,'call_expression').some(c=>field(c,'function')?.text===name(loader)))
     const deps=nodes(field(effect,'arguments'),'array').at(-1)
     const retry=nodes(retryFn,'call_expression').some(n=>{
       const state=stateFor(field(n,'function')?.text)
       const id=field(state,'name')?.namedChildren[0]?.text
       return id&&nodes(deps,'identifier').some(v=>v.text===id)
     })
     let priorError=null
     if(changed&&retry&&rev){
       try{
         const old=parse('HEAD',file)
         const prev=nodes(old,'try_statement').find(n=>nodes(field(n,'body'),'call_expression').some(c=>field(c,'function')?.text===fn))
         const catchNode=field(prev,'handler')
         if(catchNode&&field(catchNode,'body').namedChildren.length===1&&/^console\.error\(/.test(field(catchNode,'body').namedChildren[0].text))priorError=ref(file,catchNode)
       }catch{}
     }
     const profile=endpoint==='/me'&&verb==='GET'&&display?.text.includes('full_name')&&output
     const mocks=[...new Set(nodes(root,'jsx_attribute').flatMap(n=>nodes(n,'identifier').map(id=>id.text).filter(t=>/^mock[A-Z]/.test(t))))]
     const edges=links(file,service)
     results.push({parts:pageBranches(file,root,edges),file,rev,fn,verb,endpoint,mocks,before,timeoutMs,priorError,retry:retry?inspect(file,retryFn):null,retryButton:retry?ref(file,button):null,profile:!!profile,onlyLog,fallback,
       start:inspect(file,effect||loader||tr),request:inspect(file,call),api:inspect(service,http),signature:{...ref(service,fun),code:fun.text.split('\n')[0]},
       ok:inspect(file,setter||block),fail:inspect(file,handler),display:display&&inspect(file,display),output:output&&ref(file,output),
       mounted:!!effect,changed,edges,hashes})
    }
   }catch{}
 }
 return results
}
main().then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error(e);process.exitCode=1})
